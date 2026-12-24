const { EmbedBuilder, MessageFlags } = require('discord.js');
const { COLOR, MAX_WINNERS, canManage, findGiveaway, rerollGiveaway } = require('../Utility/giveaways');

const errorEmbed = (text) => new EmbedBuilder().setColor('Red').setDescription(`:x: | ${text}`);

module.exports = {
    description: 'Retirer au sort de nouveaux gagnants pour un giveaway terminé (permission « Gérer le serveur »)',
    guilds: ['mainGuildID'],
    options: [
        { name: 'message', desc: 'ID ou lien du message du giveaway (le dernier terminé de ce salon par défaut)', type: 'string', required: false },
        { name: 'gagnants', desc: 'Nombre de nouveaux gagnants à tirer (1 par défaut)', type: 'int', required: false }
    ],
    run: async (Client, interaction) => {
        const fail = (text) => interaction.reply({ embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral });
        if (!canManage(interaction.member)) return fail('Il faut la permission « Gérer le serveur » pour gérer les giveaways.');

        const count = interaction.options.getInteger('gagnants') ?? 1;
        if (count < 1 || count > MAX_WINNERS) return fail(`Le nombre de gagnants doit être compris entre 1 et ${MAX_WINNERS}.`);

        const ref = interaction.options.getString('message');
        const g = await findGiveaway(Client, interaction, ref, { ended: true });
        if (!g) return fail(ref
            ? 'Aucun giveaway terminé ne correspond à ce message (il est peut-être encore en cours : utilise `/giveawayend`).'
            : 'Aucun giveaway terminé dans ce salon : indique l\'ID ou le lien du message.');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const winners = await rerollGiveaway(Client, g, count);
        if (!winners.length) return interaction.editReply({ embeds: [errorEmbed('Plus aucun participant éligible à tirer au sort (les gagnants précédents sont exclus).')] });

        return interaction.editReply({
            embeds: [new EmbedBuilder().setColor(COLOR).setDescription(`🎉 | Nouveau tirage pour **${g.prize}** : ${winners.map(id => `<@${id}>`).join(', ')}${winners.length < count ? `\n*Seulement ${winners.length} participant(s) éligible(s) restant(s).*` : ''}`)]
        });
    }
};
