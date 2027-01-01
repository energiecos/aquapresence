import { canAccess } from "@aquapresence/shared";
import { useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { ClubPlanning } from "./ClubPlanning";
import { MyPlanning } from "./MyPlanning";

/** One planning for everybody: the club's, for who may read it, and one's own sessions. */
export function PlanningPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  if (!canAccess(user, "planning")) return <MyPlanning />;
  const own = params.has("moi");
  const views = (
    <div role="group" aria-label="Séances affichées" className="segments">
      <button type="button" aria-pressed={!own} onClick={() => setParams({}, { replace: true })}>
        Club
      </button>
      <button
        type="button"
        aria-pressed={own}
        onClick={() => setParams({ moi: "1" }, { replace: true })}
      >
        Mes séances
      </button>
    </div>
  );
  return own ? <MyPlanning views={views} /> : <ClubPlanning views={views} />;
}
