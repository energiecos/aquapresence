import { PrivacyHint } from "../../components/ui/PrivacyHint";

export function TrainingText({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block space-y-1">
        <span className="font-medium">{label}</span>
        <textarea
          className="block min-h-56 w-full rounded-xl border border-line bg-surface p-3"
          required={required}
          maxLength={4000}
          placeholder={"Échauffement : 300 m\nÉducatifs : 6 × 50 m\nCorps de séance : …"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <PrivacyHint value={value} />
      <p className="mt-1 text-sm text-muted">
        Lisible par tous les entraîneurs. N’écris ni nom de nageur ni information de santé.
      </p>
    </div>
  );
}
