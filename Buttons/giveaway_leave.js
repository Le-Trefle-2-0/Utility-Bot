const { scheduleCountRefresh } = require('../Utility/giveaways');

module.exports = async (Client, interaction) => {
    // customId : giveaway_leave_{giveawayID} (bouton du message éphémère proposé à un participant)
    const giveawayID = Number(interaction.customId.split('_').pop());
    const update = (content) => interaction.update({ content, components: [] }).catch(() => null);

    try {
        const g = await Client.Giveaways.findByPk(giveawayID);
        if (!g || g.ended) return update('⏰ | Ce giveaway est terminé : impossible de s\'en retirer.');

        const removed = await Client.GiveawayEntries.destroy({ where: { giveawayID: g.id, userID: interaction.user.id } });
        if (removed) scheduleCountRefresh(Client, g.id);
        return update(removed
            ? `👋 | Tu t'es retiré du giveaway **${g.prize}**.`
            : `Tu ne participais pas au giveaway **${g.prize}**.`);
    } catch (e) {
        Client.log?.error?.(`[Giveaway] Retrait : ${e.stack || e.message}`);
        return update(':x: | Une erreur est survenue, réessaie dans un instant.');
    }
};
