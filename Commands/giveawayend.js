const { EmbedBuilder, MessageFlags } = require('discord.js');
const { COLOR, canManage, findGiveaway, endGiveaway, parseWinners } = require('../Utility/giveaways');

const errorEmbed = (text) => new EmbedBuilder().setColor('Red').setDescription(`:x: | ${text}`);

module.exports = {
    description: 'Terminer un giveaway maintenant et tirer les gagnants (permission « Gérer le serveur »)',
    guilds: ['mainGuildID'],
    options: [
        { name: 'message', desc: 'ID ou lien du message du giveaway (le dernier de ce salon par défaut)', type: 'string', required: false }
    ],
    run: async (Client, interaction) => {
        const fail = (text) => interaction.reply({ embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral });
        if (!canManage(interaction.member)) return fail('Il faut la permission « Gérer le serveur » pour gérer les giveaways.');

        const ref = interaction.options.getString('message');
        const g = await findGiveaway(Client, interaction, ref, { ended: false });
        if (!g) return fail(ref ? 'Aucun giveaway en cours ne correspond à ce message.' : 'Aucun giveaway en cours dans ce salon : indique l\'ID ou le lien du message.');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const winners = await endGiveaway(Client, g);
        if (winners === null) return interaction.editReply({ embeds: [errorEmbed('Ce giveaway vient déjà de se terminer.')] });

        return interaction.editReply({
            embeds: [new EmbedBuilder().setColor(COLOR).setDescription(winners.length
                ? `🎉 | Giveaway **${g.prize}** terminé. Gagnant${winners.length > 1 ? 's' : ''} : ${parseWinners(g).map(id => `<@${id}>`).join(', ')}`
                : `🎉 | Giveaway **${g.prize}** terminé, sans gagnant (aucun participant éligible).`)]
        });
    }
};
