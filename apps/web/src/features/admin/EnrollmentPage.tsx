import { useSearchParams } from "react-router";
import { Camps } from "./Camps";
import { Places } from "./Places";

export function EnrollmentPage() {
  const [params, setParams] = useSearchParams();
  const camps = params.has("stages");
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Affichage" className="segments">
        <button
          type="button"
          aria-pressed={!camps}
          onClick={() => setParams({}, { replace: true })}
        >
          Places et file d’attente
        </button>
        <button
          type="button"
          aria-pressed={camps}
          onClick={() => setParams({ stages: "1" }, { replace: true })}
        >
          Stages
        </button>
      </div>
      {camps ? <Camps /> : <Places />}
    </div>
  );
}
