// Colis rattachés au compte par numéro de téléphone (client-app-expeditions-rattachees.md).
// Seul le créateur (`user_id`) peut annuler, modifier, demander un enlèvement ou évaluer :
// ces routes répondent 404 aux comptes seulement rattachés.
export const isCreator = (exp, user) => (exp?.user_id != null && user?.id != null
  ? String(exp.user_id) === String(user.id)
  : exp?.mon_role !== 'destinataire');

export const isRecipient = (exp) => exp?.mon_role === 'destinataire';
