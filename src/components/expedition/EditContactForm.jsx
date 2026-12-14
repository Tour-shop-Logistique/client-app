import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import expeditionService from '../../services/expeditionService';
import { emailInvalid } from '../../utils/contact';

// Champs acceptés par PUT /modifier-contact (les autres sont ignorés) :
// api-modification-annulation-expedition-client.md §1. `from` : clé du contact
// tel que normalisé par la page de détail.
const FIELDS = [
  { key: 'nom_prenom', from: 'nom', label: 'Nom et prénom', max: 255, required: true },
  { key: 'telephone', from: 'telephone', label: 'Téléphone', max: 30, required: true, type: 'tel' },
  { key: 'email', from: 'email', label: 'Email (optionnel)', max: 255, type: 'email' },
  { key: 'adresse', from: 'adresse', label: 'Adresse', max: 500 },
  { key: 'quartier', from: 'quartier', label: 'Quartier', max: 255 },
  { key: 'ville', from: 'ville', label: 'Ville', max: 255 },
  { key: 'code_postal', from: 'codePostal', label: 'Code postal', max: 20 },
];

const initialValues = (person) =>
  Object.fromEntries(FIELDS.map((f) => [f.key, String(person[f.from] ?? '')]));

export default function EditContactForm({ expeditionId, who, person, onSaved, onStale }) {
  // Figées à l'ouverture : un rechargement temps réel n'écrase pas la saisie.
  const [initial] = useState(() => initialValues(person));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);

  const setValue = (key, value) => {
    setValues((v) => ({ ...v, [key]: key === 'telephone' ? value.replace(/[^\d\s+()-]/g, '') : value }));
    setErrors((e) => ({ ...e, [key]: '' }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    // Seuls les champs modifiés sont envoyés, les autres sont conservés.
    const changes = {};
    const invalid = {};
    FIELDS.forEach(({ key, required }) => {
      const value = values[key].trim();
      if (value === initial[key].trim()) return;
      // Un champ obligatoire à la création ne peut pas être vidé.
      if (!value && (required || key === 'adresse' || key === 'ville')) invalid[key] = 'Ce champ ne peut pas être vide.';
      changes[key] = value || null;
    });
    if (changes.email && emailInvalid({ email: changes.email })) invalid.email = 'Adresse e-mail invalide.';

    setErrors(invalid);
    if (Object.keys(invalid).length) return;
    if (!Object.keys(changes).length) {
      toast.info('Aucune modification à enregistrer.');
      return;
    }

    setSaving(true);
    setSubmitError('');
    try {
      const res = await expeditionService.updateContact(expeditionId, { [who]: changes });
      toast.success('Informations de contact mises à jour.');
      onSaved(res?.data);
    } catch (err) {
      setSubmitError(
        Object.values(err.response?.data?.errors || {}).flat().join(' ') ||
          err.response?.data?.message ||
          'Impossible de modifier ces informations pour le moment.'
      );
      if (err.response?.status === 404) onStale();
      setSaving(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={handleSubmit} noValidate>
      {FIELDS.map(({ key, label, max, type = 'text' }) => (
        <label key={key} className="block text-sm font-medium text-surface-700">
          {label}
          <input
            type={type}
            maxLength={max}
            autoComplete="off"
            aria-invalid={errors[key] ? true : undefined}
            className={`input-field mt-1 py-2.5 ${errors[key] ? 'border-red-400 ring-2 ring-red-100' : ''}`}
            value={values[key]}
            onChange={(e) => setValue(key, e.target.value)}
          />
          {errors[key] && <span className="mt-1 block text-xs font-normal text-red-600">{errors[key]}</span>}
        </label>
      ))}
      <p className="text-caption text-surface-500">Seules les coordonnées changent : le trajet, les colis et le tarif restent les mêmes.</p>
      {submitError && <p className="text-sm text-red-600" role="alert">{submitError}</p>}
      <button type="submit" className="btn-primary h-12 w-full" disabled={saving}>
        {saving && <Loader2 size={16} className="animate-spin" />} Enregistrer
      </button>
    </form>
  );
}
