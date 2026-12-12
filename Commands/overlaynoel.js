const { AttachmentBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { buildAvatars } = require('../Utility/avatarOverlay');

const COOLDOWN_MS = 30 * 1000;
const lastUse = new Map();
let running = 0;
const MAX_CONCURRENT = 3;

const errorEmbed = (text) => new EmbedBuilder().setColor('Red').setDescription(`:x: | ${text}`);

module.exports = {
    description: 'Ajouter l\'overlay de Noël à ta photo de profil 🎄',
    guilds: ['mainGuildID'],
    options: [],
    run: async (Client, interaction) => {
        const now = Date.now();
        const wait = (lastUse.get(interaction.user.id) ?? 0) + COOLDOWN_MS - now;
        if (wait > 0) {
            return interaction.reply({
                embeds: [errorEmbed(`Patiente encore ${Math.ceil(wait / 1000)} s avant de relancer la commande.`)],
                flags: MessageFlags.Ephemeral
            });
        }
        if (running >= MAX_CONCURRENT) {
            return interaction.reply({
                embeds: [errorEmbed('Beaucoup de monde passe par ici en ce moment, réessaie dans quelques secondes !')],
                flags: MessageFlags.Ephemeral
            });
        }

        lastUse.set(interaction.user.id, now);
        running++;
        // Le traitement d'un GIF peut dépasser les 3 s autorisées pour répondre
        await interaction.deferReply();

        try {
            // Photo vue sur ce serveur : avatar de serveur s'il existe, sinon avatar global
            const source = interaction.member?.avatar ? interaction.member : interaction.user;
            const hasAnimated = Boolean(source.avatar?.startsWith('a_'));

            const result = await buildAvatars(
                source.displayAvatarURL({ extension: 'png', size: 1024, forceStatic: true }),
                hasAnimated ? source.displayAvatarURL({ extension: 'gif', size: 1024, forceStatic: false }) : null
            );

            const files = [new AttachmentBuilder(result.png, { name: 'avatar_noel.png' })];
            if (result.gif) files.push(new AttachmentBuilder(result.gif, { name: 'avatar_noel_anime.gif' }));
            files.push(new AttachmentBuilder(result.original.buffer, { name: `avatar_original.${result.original.ext}` }));

            const embed = new EmbedBuilder()
                .setColor('8cc088')
                .setTitle(`🎄 ${interaction.member?.displayName ?? interaction.user.username} adopte l'overlay de Noël !`)
                .setImage(result.gif ? 'attachment://avatar_noel_anime.gif' : 'attachment://avatar_noel.png')
                .addFields(
                    {
                        name: '💾 D\'abord, garde ton originale',
                        value: `Enregistre \`avatar_original.${result.original.ext}\` : Discord ne conserve pas l'historique des photos de profil. `
                            + 'Pour la remettre après les fêtes, renvoie-la avec les étapes ci-dessous (tu peux aussi la retrouver ici dans le salon).'
                    },
                    {
                        name: '🖥️ Sur ordinateur',
                        value: '1. Enregistre l\'image du message (clic droit → *Enregistrer l\'image*).\n'
                            + '2. Ouvre **Paramètres utilisateur** (⚙️ en bas à gauche) → **Profils**.\n'
                            + '3. Clique sur **Changer l\'avatar** → **Importer une image** puis choisis le fichier.\n'
                            + '4. Recadre si besoin, clique sur **Appliquer**, puis **Enregistrer les modifications**.'
                    },
                    {
                        name: '📱 Sur mobile',
                        value: '1. Maintiens ton doigt sur l\'image → **Enregistrer** (ou **Télécharger**).\n'
                            + '2. Onglet **Toi** (ta photo en bas à droite) → **Modifier le profil**.\n'
                            + '3. Touche ton avatar → **Choisir depuis la galerie**, sélectionne le fichier, puis **Enregistrer**.'
                    },
                    {
                        name: '🏠 Juste pour ce serveur ?',
                        value: 'Dans **Paramètres utilisateur → Profils de serveur**, choisis ce serveur : tu peux y mettre l\'overlay sans toucher à ta photo globale.'
                    }
                );

            if (result.animated) {
                embed.addFields({
                    name: '✨ Photo animée détectée',
                    value: result.gif
                        ? '`avatar_noel_anime.gif` garde l\'animation (réservé aux abonnés Nitro). '
                            + '`avatar_noel.png` est une version fixe, utilisable par tout le monde.'
                        : 'La photo animée est trop lourde pour que je conserve l\'animation avec l\'overlay : voici une version fixe (`avatar_noel.png`). '
                            + 'L\'animation d\'origine est dans `avatar_original.gif`.'
                });
            }

            embed.setFooter({ text: 'Envie de t\'y mettre aussi ? Tape /overlaynoel 🎅' });

            await interaction.editReply({ embeds: [embed], files });
        } catch (err) {
            // Pas de cooldown si la génération a échoué : le membre peut réessayer tout de suite
            lastUse.delete(interaction.user.id);
            Client.log?.error?.(`[Overlay] /overlaynoel : ${err.stack || err.message}`);
            await interaction.editReply({ embeds: [errorEmbed('Impossible de générer ton overlay pour le moment, réessaie dans un instant.')] }).catch(() => {});
        } finally {
            running--;
        }
    }
};
