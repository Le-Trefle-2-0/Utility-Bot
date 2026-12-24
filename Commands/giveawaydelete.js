const { EmbedBuilder, MessageFlags } = require('discord.js');
const { COLOR, canManage, findGiveaway } = require('../Utility/giveaways');

const errorEmbed = (text) => new EmbedBuilder().setColor('Red').setDescription(`:x: | ${text}`);

module.exports = {
    description: 'Annuler un giveaway sans tirage : supprime son message (permission « Gérer le serveur »)',
    guilds: ['mainGuildID'],
    options: [
        { name: 'message', desc: 'ID ou lien du message du giveaway', type: 'string', required: true }
    ],
    run: async (Client, interaction) => {
        const fail = (text) => interaction.reply({ embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral });
        if (!canManage(interaction.member)) return fail('Il faut la permission « Gérer le serveur » pour gérer les giveaways.');

        const g = await findGiveaway(Client, interaction, interaction.options.getString('message'));
        if (!g) return fail('Aucun giveaway ne correspond à ce message.');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const channel = await Client.channels.fetch(g.channelID).catch(() => null);
        if (g.messageID && channel?.isTextBased()) await channel.messages.delete(g.messageID).catch(() => null);
        await Client.GiveawayEntries.destroy({ where: { giveawayID: g.id } });
        await g.destroy();

        Client.log?.info?.(`[Giveaway] #${g.id} « ${g.prize} » supprimé par ${interaction.user.tag}`);
        return interaction.editReply({ embeds: [new EmbedBuilder().setColor(COLOR).setDescription(`🗑️ | Giveaway **${g.prize}** supprimé.`)] });
    }
};
