const { EmbedBuilder, MessageFlags } = require('discord.js');
const { COLOR, canManage } = require('../Utility/giveaways');

module.exports = {
    description: 'Lister les giveaways en cours (permission « Gérer le serveur »)',
    guilds: ['mainGuildID'],
    options: [],
    run: async (Client, interaction) => {
        if (!canManage(interaction.member)) {
            return interaction.reply({ embeds: [new EmbedBuilder().setColor('Red').setDescription(':x: | Il faut la permission « Gérer le serveur » pour gérer les giveaways.')], flags: MessageFlags.Ephemeral });
        }

        const giveaways = await Client.Giveaways.findAll({
            where: { guildID: interaction.guild.id, ended: false },
            order: [['endsAt', 'ASC']],
            limit: 20
        });

        const lines = await Promise.all(giveaways.map(async (g) => {
            const count = await Client.GiveawayEntries.count({ where: { giveawayID: g.id } });
            const link = g.messageID ? `https://discord.com/channels/${g.guildID}/${g.channelID}/${g.messageID}` : `<#${g.channelID}>`;
            return `🎉 [**${g.prize}**](${link}) — ${g.winnerCount} gagnant${g.winnerCount > 1 ? 's' : ''}, ${count} participant${count > 1 ? 's' : ''}, fin <t:${Math.floor(g.endsAt.getTime() / 1000)}:R>`;
        }));

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setColor(COLOR)
                .setTitle('Giveaways en cours')
                .setDescription(lines.length ? lines.join('\n') : 'Aucun giveaway en cours. Lance-en un avec `/giveawaystart`.')],
            flags: MessageFlags.Ephemeral
        });
    }
};
