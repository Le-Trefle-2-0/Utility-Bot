const { EmbedBuilder, MessageFlags, PermissionsBitField, ChannelType } = require('discord.js');
const { COLOR, MAX_WINNERS, canManage, parseDuration, buildEmbed, buildComponents } = require('../Utility/giveaways');

const MIN_DURATION = 60 * 1000;
const MAX_DURATION = 60 * 24 * 60 * 60 * 1000;
const errorEmbed = (text) => new EmbedBuilder().setColor('Red').setDescription(`:x: | ${text}`);

module.exports = {
    description: 'Lancer un giveaway (permission « Gérer le serveur »)',
    guilds: ['mainGuildID'],
    options: [
        { name: 'duree', desc: 'Durée (ex : 30m, 2h, 1d, 1d12h, 1sem)', type: 'string', required: true },
        { name: 'gagnants', desc: `Nombre de gagnants (1 à ${MAX_WINNERS})`, type: 'int', required: true },
        { name: 'lot', desc: 'Ce qui est à gagner', type: 'string', required: true },
        { name: 'salon', desc: 'Salon du giveaway (celui-ci par défaut)', type: 'channel', required: false },
        { name: 'description', desc: 'Texte affiché sous le titre (conditions, infos…)', type: 'string', required: false },
        { name: 'role_requis', desc: 'Rôle nécessaire pour participer', type: 'role', required: false },
        { name: 'niveau_min', desc: 'Niveau minimum pour participer', type: 'int', required: false },
        { name: 'mention', desc: 'Rôle à mentionner à l\'annonce du giveaway', type: 'role', required: false }
    ],
    run: async (Client, interaction) => {
        const fail = (text) => interaction.reply({ embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral });
        if (!canManage(interaction.member)) return fail('Il faut la permission « Gérer le serveur » pour lancer un giveaway.');

        const duration = parseDuration(interaction.options.getString('duree'));
        const winnerCount = interaction.options.getInteger('gagnants');
        const prize = interaction.options.getString('lot').trim().slice(0, 200);
        const channel = interaction.options.getChannel('salon') ?? interaction.channel;
        const description = interaction.options.getString('description')?.trim().replace(/\\n/g, '\n').slice(0, 1500) || null;
        const requiredRole = interaction.options.getRole('role_requis');
        const minLevel = interaction.options.getInteger('niveau_min');
        const pingRole = interaction.options.getRole('mention');

        if (!duration) return fail('Durée invalide : utilise par exemple `30m`, `2h`, `1d`, `1d12h` ou `1sem`.');
        if (duration < MIN_DURATION || duration > MAX_DURATION) return fail('La durée doit être comprise entre 1 minute et 60 jours.');
        if (winnerCount < 1 || winnerCount > MAX_WINNERS) return fail(`Le nombre de gagnants doit être compris entre 1 et ${MAX_WINNERS}.`);
        if (!prize) return fail('Indique le lot à gagner.');
        if (minLevel !== null && (minLevel < 1 || minLevel > 500)) return fail('Le niveau minimum doit être compris entre 1 et 500.');
        if (requiredRole && requiredRole.id === interaction.guild.id) return fail('Le rôle @everyone ne peut pas être un rôle requis.');
        if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) return fail('Le giveaway doit être lancé dans un salon textuel ou d\'annonces.');

        const me = interaction.guild.members.me;
        const perms = channel.permissionsFor(me);
        const needed = [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks];
        if (!perms?.has(needed)) return fail(`Je n'ai pas les permissions pour écrire dans ${channel} (voir le salon, envoyer des messages, intégrer des liens).`);
        if (pingRole && !pingRole.mentionable && !perms.has(PermissionsBitField.Flags.MentionEveryone)) {
            return fail(`Je ne peux pas mentionner ${pingRole} : rends-le mentionnable ou donne-moi la permission de mentionner tous les rôles.`);
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const g = await Client.Giveaways.create({
            guildID: interaction.guild.id,
            channelID: channel.id,
            prize,
            description,
            winnerCount,
            hostID: interaction.user.id,
            endsAt: new Date(Date.now() + duration),
            requiredRoleID: requiredRole?.id ?? null,
            minLevel: minLevel ?? null
        });

        let message;
        try {
            message = await channel.send({
                content: pingRole ? `${pingRole}` : undefined,
                embeds: [buildEmbed(g, 0)],
                components: buildComponents(g),
                allowedMentions: { roles: pingRole ? [pingRole.id] : [], parse: pingRole?.id === interaction.guild.id ? ['everyone'] : [] }
            });
        } catch (e) {
            await g.destroy();
            Client.log?.error?.(`[Giveaway] Envoi du message : ${e.stack || e.message}`);
            return interaction.editReply({ embeds: [errorEmbed('Impossible d\'envoyer le message du giveaway.')] });
        }
        await g.update({ messageID: message.id });

        Client.log?.info?.(`[Giveaway] #${g.id} « ${prize} » lancé par ${interaction.user.tag} dans #${channel.name}`);
        return interaction.editReply({
            embeds: [new EmbedBuilder().setColor(COLOR).setDescription(`🎉 | Giveaway **${prize}** lancé dans ${channel} : ${message.url}\nTirage ${`<t:${Math.floor(g.endsAt.getTime() / 1000)}:R>`}.`)]
        });
    }
};
