const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require('discord.js');
const { randomInt } = require('crypto');
const { Op } = require('sequelize');
const { levelFromXp } = require('./levels');

/**
 * Giveaways, sur le modèle des bots classiques (GiveawayBot & co) :
 * - un message avec un bouton 🎉 « Participer » ; recliquer propose de quitter le giveaway ;
 * - tirage automatique à la date de fin (vérifié toutes les 10 s, et survit aux redémarrages) ;
 * - gagnants tirés avec un générateur cryptographique, parmi les participants encore présents et éligibles ;
 * - fin anticipée, reroll, liste et suppression par commande.
 */

const COLOR = 'ff4d6d';
const ENDED_COLOR = '2b2d31';
const TICK_MS = 10 * 1000;
const COUNT_REFRESH_MS = 3 * 1000;                     // regroupe les mises à jour du compteur de participants
const KEEP_ENDED_MS = 30 * 24 * 60 * 60 * 1000;        // données d'un giveaway terminé gardées 30 jours (reroll possible)
const MAX_WINNERS = 50;

const ts = (date, style) => `<t:${Math.floor(new Date(date).getTime() / 1000)}:${style}>`;
const parseWinners = (g) => { try { return JSON.parse(g.winners || '[]'); } catch { return []; } };
const mentionList = (ids) => ids.map(id => `<@${id}>`).join(', ');

/** Droit de gérer les giveaways : « Gérer le serveur » (comme la plupart des bots de giveaway). */
const canManage = (member) => member?.permissions?.has(PermissionsBitField.Flags.ManageGuild) ?? false;

// ---------- Saisie ----------

const UNITS = { s: 1e3, sec: 1e3, m: 6e4, min: 6e4, h: 36e5, d: 864e5, j: 864e5, w: 6048e5, sem: 6048e5 };

/** Lit une durée du type « 30m », « 2h », « 1d12h », « 1j 6h 30m ». Renvoie des millisecondes ou null. */
function parseDuration(input) {
    const text = input.toLowerCase().replace(/\s+/g, '');
    if (!/^(\d+(sem|min|sec|[smhdjw]))+$/.test(text)) return null;
    let total = 0;
    for (const [, n, unit] of text.matchAll(/(\d+)(sem|min|sec|[smhdjw])/g)) total += Number(n) * UNITS[unit];
    return total || null;
}

/** Extrait l'ID d'un message depuis un ID brut ou un lien `discord.com/channels/...`. */
function parseMessageRef(input) {
    const m = input?.trim().match(/(?:channels\/\d+\/\d+\/)?(\d{17,20})\/?$/);
    return m ? m[1] : null;
}

/**
 * Retrouve un giveaway par ID/lien de message ; sans référence, prend le plus récent du salon
 * (`ended` : true = terminés seulement, false = en cours seulement, undefined = tous).
 */
async function findGiveaway(Client, interaction, ref, { ended } = {}) {
    const where = { guildID: interaction.guild.id };
    if (ended !== undefined) where.ended = ended;
    if (ref) {
        const messageID = parseMessageRef(ref);
        if (!messageID) return null;
        return Client.Giveaways.findOne({ where: { ...where, messageID } });
    }
    return Client.Giveaways.findOne({ where: { ...where, channelID: interaction.channel.id }, order: [['createdAt', 'DESC']] });
}

// ---------- Affichage ----------

function requirementLines(g) {
    const lines = [];
    if (g.requiredRoleID) lines.push(`Rôle requis : <@&${g.requiredRoleID}>`);
    if (g.minLevel) lines.push(`Niveau minimum : **${g.minLevel}**`);
    return lines;
}

function buildEmbed(g, entryCount) {
    const winners = parseWinners(g);
    const lines = [];
    if (g.description) lines.push(g.description, '');

    if (g.ended) {
        lines.push(`Terminé : ${ts(g.endsAt, 'R')} (${ts(g.endsAt, 'f')})`);
        lines.push(`Organisé par : <@${g.hostID}>`);
        lines.push(`Participants : **${entryCount}**`);
        lines.push(`Gagnant${winners.length > 1 ? 's' : ''} : ${winners.length ? mentionList(winners) : '*aucun participant éligible*'}`);
    } else {
        lines.push(`Fin : ${ts(g.endsAt, 'R')} (${ts(g.endsAt, 'f')})`);
        lines.push(`Organisé par : <@${g.hostID}>`);
        lines.push(`Participants : **${entryCount}**`);
        lines.push(`Gagnant${g.winnerCount > 1 ? 's' : ''} : **${g.winnerCount}**`);
        const req = requirementLines(g);
        if (req.length) lines.push('', '**Conditions**', ...req.map(l => `• ${l}`));
    }

    return new EmbedBuilder()
        .setColor(g.ended ? ENDED_COLOR : COLOR)
        .setTitle(`🎉 ${g.prize}`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: g.ended ? 'Giveaway terminé' : `${g.winnerCount} gagnant${g.winnerCount > 1 ? 's' : ''} • Fin le` })
        .setTimestamp(new Date(g.endsAt));
}

function buildComponents(g) {
    const button = g.ended
        ? new ButtonBuilder().setCustomId(`giveaway_enter_${g.id}`).setLabel('Giveaway terminé').setEmoji('🎉').setStyle(ButtonStyle.Secondary).setDisabled(true)
        : new ButtonBuilder().setCustomId(`giveaway_enter_${g.id}`).setLabel('Participer').setEmoji('🎉').setStyle(ButtonStyle.Primary);
    return [new ActionRowBuilder().addComponents(button)];
}

const countEntries = (Client, g) => Client.GiveawayEntries.count({ where: { giveawayID: g.id } });

async function fetchMessage(Client, g) {
    if (!g.messageID) return null;
    const channel = await Client.channels.fetch(g.channelID).catch(() => null);
    if (!channel?.isTextBased()) return null;
    return channel.messages.fetch(g.messageID).catch(() => null);
}

/** Réécrit le message du giveaway (embed + bouton) à partir de la base. */
async function refreshMessage(Client, g) {
    const message = await fetchMessage(Client, g);
    if (!message) return null;
    const count = await countEntries(Client, g);
    await message.edit({ embeds: [buildEmbed(g, count)], components: buildComponents(g) }).catch(() => null);
    return message;
}

const pendingRefresh = new Map(); // giveawayID -> timeout

/** Met à jour le compteur de participants, au plus une fois toutes les quelques secondes. */
function scheduleCountRefresh(Client, giveawayID) {
    if (pendingRefresh.has(giveawayID)) return;
    pendingRefresh.set(giveawayID, setTimeout(async () => {
        pendingRefresh.delete(giveawayID);
        const g = await Client.Giveaways.findByPk(giveawayID).catch(() => null);
        if (g && !g.ended) await refreshMessage(Client, g);
    }, COUNT_REFRESH_MS));
}

// ---------- Éligibilité ----------

async function memberLevel(Client, guildID, userID) {
    const row = await Client.Levels.findOne({ where: { guildID, userID } });
    return row ? levelFromXp(row.xp) : 0;
}

/** Renvoie null si le membre peut participer, sinon la raison du refus. */
async function checkEligibility(Client, g, member) {
    if (!member || member.user.bot) return 'Ce compte ne peut pas participer.';
    if (g.requiredRoleID && !member.roles.cache.has(g.requiredRoleID)) {
        return `Il faut le rôle <@&${g.requiredRoleID}> pour participer à ce giveaway.`;
    }
    if (g.minLevel) {
        const level = await memberLevel(Client, g.guildID, member.id);
        if (level < g.minLevel) return `Il faut être au moins niveau **${g.minLevel}** pour participer (tu es niveau **${level}**).`;
    }
    return null;
}

// ---------- Tirage ----------

/** Mélange de Fisher-Yates avec un aléa cryptographique (tirage non prévisible). */
function shuffle(items) {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/**
 * Tire `count` gagnants parmi les participants, en excluant `exclude`. Un participant qui a quitté le serveur
 * ou ne remplit plus les conditions est écarté et remplacé par le suivant.
 */
async function drawWinners(Client, g, count, exclude = []) {
    const guild = await Client.guilds.fetch(g.guildID).catch(() => null);
    if (!guild) return [];
    const excluded = new Set(exclude);
    const entries = await Client.GiveawayEntries.findAll({ where: { giveawayID: g.id }, attributes: ['userID'] });
    const pool = shuffle(entries.map(e => e.userID).filter(id => !excluded.has(id)));

    const winners = [];
    for (const userID of pool) {
        if (winners.length >= count) break;
        const member = await guild.members.fetch(userID).catch(() => null);
        if (member && !(await checkEligibility(Client, g, member))) winners.push(userID);
    }
    return winners;
}

async function announce(Client, g, message, content) {
    const payload = { content, allowedMentions: { users: parseWinners(g) } };
    if (message) return message.reply({ ...payload, allowedMentions: { ...payload.allowedMentions, repliedUser: false } }).catch(() => null);
    const channel = await Client.channels.fetch(g.channelID).catch(() => null);
    return channel?.isTextBased() ? channel.send(payload).catch(() => null) : null;
}

/** Termine un giveaway (une seule fois, même si le ticker et une commande arrivent en même temps). */
async function endGiveaway(Client, g) {
    const now = new Date();
    const endsAt = g.endsAt > now ? now : g.endsAt;
    const [updated] = await Client.Giveaways.update({ ended: true, endsAt }, { where: { id: g.id, ended: false } });
    if (!updated) return null;
    await g.reload();

    const winners = await drawWinners(Client, g, g.winnerCount);
    await g.update({ winners: JSON.stringify(winners) });

    const message = await refreshMessage(Client, g);
    const link = message ? `\n${message.url}` : '';
    const content = winners.length
        ? `🎉 Félicitations ${mentionList(winners)} ! Vous remportez **${g.prize}** !${link}`
        : `😕 Personne n'a gagné **${g.prize}** : aucun participant éligible.${link}`;
    await announce(Client, g, message, content);

    Client.log?.info?.(`[Giveaway] #${g.id} « ${g.prize} » terminé : ${winners.length ? winners.join(', ') : 'aucun gagnant'}`);
    return winners;
}

/** Retire de nouveaux gagnants (par défaut 1), en excluant ceux déjà tirés. */
async function rerollGiveaway(Client, g, count = 1) {
    const previous = parseWinners(g);
    const winners = await drawWinners(Client, g, count, previous);
    if (!winners.length) return [];

    await g.update({ winners: JSON.stringify([...previous, ...winners]) });
    const message = await refreshMessage(Client, g);
    await announce(Client, { ...g.get(), winners: JSON.stringify(winners) }, message,
        `🎉 Nouveau tirage : félicitations ${mentionList(winners)} ! Vous remportez **${g.prize}** !${message ? `\n${message.url}` : ''}`);
    return winners;
}

// ---------- Ticker ----------

let ticking = false;
let lastCleanup = 0;

async function tick(Client) {
    if (ticking) return;
    ticking = true;
    try {
        const due = await Client.Giveaways.findAll({ where: { ended: false, endsAt: { [Op.lte]: new Date() } } });
        for (const g of due) {
            await endGiveaway(Client, g).catch(err => Client.log?.error?.(`[Giveaway] Fin de #${g.id} : ${err.stack || err.message}`));
        }

        // Ménage quotidien : giveaways terminés depuis plus de 30 jours
        if (Date.now() - lastCleanup > 24 * 60 * 60 * 1000) {
            lastCleanup = Date.now();
            const old = await Client.Giveaways.findAll({ where: { ended: true, endsAt: { [Op.lt]: new Date(Date.now() - KEEP_ENDED_MS) } }, attributes: ['id'] });
            if (old.length) {
                const ids = old.map(g => g.id);
                await Client.GiveawayEntries.destroy({ where: { giveawayID: { [Op.in]: ids } } });
                await Client.Giveaways.destroy({ where: { id: { [Op.in]: ids } } });
            }
        }
    } finally {
        ticking = false;
    }
}

function startTicker(Client) {
    const run = () => tick(Client).catch(err => Client.log?.error?.(`[Giveaway] ${err.stack || err.message}`));
    run();
    setInterval(run, TICK_MS);
}

module.exports = {
    COLOR, MAX_WINNERS,
    canManage, parseDuration, parseMessageRef, findGiveaway, parseWinners,
    buildEmbed, buildComponents, countEntries, refreshMessage, scheduleCountRefresh,
    checkEligibility, endGiveaway, rerollGiveaway,
    tick, startTicker
};
