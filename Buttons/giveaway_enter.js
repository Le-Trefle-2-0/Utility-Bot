const { MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { UniqueConstraintError } = require('sequelize');
const { checkEligibility, scheduleCountRefresh } = require('../Utility/giveaways');

module.exports = async (Client, interaction) => {
    // customId : giveaway_enter_{giveawayID}
    const giveawayID = Number(interaction.customId.split('_').pop());
    const reply = (content, components = []) => interaction.reply({ content, components, flags: MessageFlags.Ephemeral }).catch(() => null);

    try {
        const g = await Client.Giveaways.findByPk(giveawayID);
        if (!g || g.ended || g.endsAt <= new Date()) return reply('⏰ | Ce giveaway est terminé.');

        const existing = await Client.GiveawayEntries.findOne({ where: { giveawayID: g.id, userID: interaction.user.id } });
        if (existing) {
            return reply(`Tu participes déjà au giveaway **${g.prize}**. Tu veux te retirer ?`, [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`giveaway_leave_${g.id}`).setLabel('Quitter le giveaway').setStyle(ButtonStyle.Danger)
                )
            ]);
        }

        const refusal = await checkEligibility(Client, g, interaction.member);
        if (refusal) return reply(`:x: | ${refusal}`);

        try {
            await Client.GiveawayEntries.create({ giveawayID: g.id, userID: interaction.user.id });
        } catch (e) {
            if (!(e instanceof UniqueConstraintError)) throw e; // double clic : déjà inscrit
        }
        scheduleCountRefresh(Client, g.id);
        return reply(`🎉 | Ta participation au giveaway **${g.prize}** est enregistrée. Bonne chance !`);
    } catch (e) {
        Client.log?.error?.(`[Giveaway] Participation : ${e.stack || e.message}`);
        return reply(':x: | Une erreur est survenue, réessaie dans un instant.');
    }
};
