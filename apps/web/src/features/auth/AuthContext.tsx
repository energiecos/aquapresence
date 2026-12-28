import type { User } from "@aquapresence/shared";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { clearSyncedData, watchDraftExpiry } from "../../db/sync";
import { ApiError, api, bindAccount, setAuthHandlers } from "../../lib/api";
import {
  beginLogout,
  fetchMe,
  finishLogout,
  pendingLogout,
  PROFILE_KEY,
  readProfile,
  storeProfile,
} from "./session";
import { eraseIfAsked } from "./erase";
import { watchInactivity } from "./idle";
import { leavePush } from "../layout/push";

const ME = ["me"] as const;

// Keep the mounted "me" observer. Drop other accounts’ query results and temporary passwords.
function dropAccountData(qc: QueryClient) {
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME[0] });
  qc.getMutationCache().clear();
}

let cleanup = Promise.resolve();
function purgeLocalData(qc: QueryClient) {
  dropAccountData(qc);
  cleanup = clearSyncedData().catch(() => {
    window.dispatchEvent(new Event("aq:cleanup-error"));
    console.warn("Nettoyage du stockage local impossible.");
  });
  return cleanup;
}

let erasing = Promise.resolve();
/** Runs after the pending cleanup, which may just have parked unsent entries. */
function checkErase() {
  erasing = erasing
    .then(() => cleanup)
    .then(eraseIfAsked)
    .then((done) => {
      if (done) window.dispatchEvent(new Event("aq:erased"));
    })
    .catch((e: unknown) => {
      // Offline or slow server: asked again at the next start, reconnection or refusal.
      if (e instanceof ApiError || (e instanceof DOMException && e.name === "TimeoutError")) return;
      window.dispatchEvent(new Event("aq:cleanup-error"));
    });
}

function signOut(qc: QueryClient) {
  void qc.cancelQueries({ queryKey: ME });
  qc.setQueryData(ME, null);
  purgeLocalData(qc);
}

type Auth = {
  user: User | null;
  loading: boolean;
  expired: boolean;
  login(username: string, password: string, otp?: string): Promise<boolean>;
  /** `forget`: voluntary logout, also stops this device's alerts (not on expiry). */
  logout(options?: { forget?: boolean }): Promise<void>;
  setUser(user: User): void;
};
const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [cleanupError, setCleanupError] = useState(false);
  const [erased, setErased] = useState(false);
  useEffect(() => {
    const failed = () => setCleanupError(true);
    const wiped = () => setErased(true);
    window.addEventListener("aq:cleanup-error", failed);
    window.addEventListener("aq:erased", wiped);
    window.addEventListener("online", checkErase);
    checkErase();
    const stop = watchDraftExpiry(failed);
    return () => {
      stop();
      window.removeEventListener("aq:cleanup-error", failed);
      window.removeEventListener("aq:erased", wiped);
      window.removeEventListener("online", checkErase);
    };
  }, []);
  const [expired, setExpired] = useState(false);
  const me = useQuery({
    queryKey: ME,
    queryFn: async ({ signal }) => {
      const current = await fetchMe({ signal });
      if (!current && !signal.aborted) purgeLocalData(qc); // expired offline profile
      return current;
    },
    retry: false,
    networkMode: "always", // run the offline fallback even when the browser starts disconnected
    refetchOnReconnect: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => (query.state.data ? 5 * 60_000 : false),
  });

  const setUser = useCallback(
    (user: User, start = false) => {
      if (pendingLogout()) return;
      void qc.cancelQueries({ queryKey: ME });
      if (start) setExpired(false);
      storeProfile(user, start);
      qc.setQueryData(ME, user);
    },
    [qc],
  );

  useEffect(() => {
    setAuthHandlers({
      onUnauthenticated: () => {
        if (qc.getQueryData<User>(ME)) setExpired(true);
        storeProfile(null);
        signOut(qc);
        checkErase();
      },
      onPasswordChangeRequired: () => {
        const user = qc.getQueryData<User>(ME);
        if (user) setUser({ ...user, mustChangePassword: true });
      },
    });

    // Cookies and IndexedDB are shared by all tabs on this device.
    const accountChanged = (event: StorageEvent) => {
      if (event.key !== PROFILE_KEY && event.key !== null) return;
      const previous = qc.getQueryData<User>(ME);
      const next = readProfile();
      if (
        previous?.id === next?.id &&
        previous?.updatedAt === next?.updatedAt &&
        previous?.role === next?.role &&
        previous?.mustChangePassword === next?.mustChangePassword
      )
        return;
      void qc.cancelQueries({ queryKey: ME });
      qc.setQueryData(ME, null);
      dropAccountData(qc);
      if (next) {
        setExpired(false);
        void qc.invalidateQueries({ queryKey: ME });
      }
    };
    window.addEventListener("storage", accountChanged);
    return () => window.removeEventListener("storage", accountChanged);
  }, [qc, setUser]);

  const logout = useCallback(
    async (options?: { forget?: boolean }) => {
      const current = qc.getQueryData<User>(ME)?.id;
      if (options?.forget && current) await leavePush(current);
      beginLogout();
      signOut(qc);
      await Promise.all([cleanup, finishLogout().catch(() => undefined)]);
    },
    [qc],
  );
  const owner = me.data?.id;
  useEffect(() => {
    bindAccount(owner);
    return () => bindAccount(undefined);
  }, [owner]);
  useEffect(() => {
    if (owner)
      return watchInactivity(owner, () => {
        // A suspended tab may wake before its account-switch storage event.
        const active = readProfile();
        if (active && active.id !== owner) {
          void qc.invalidateQueries({ queryKey: ME });
          return;
        }
        if (qc.getQueryData<User>(ME)?.id === owner) {
          setExpired(true);
          void logout();
        }
      });
  }, [owner, logout, qc]);

  const value = useMemo<Auth>(
    () => ({
      user: me.data ?? null,
      loading: me.isPending,
      expired,
      setUser(user) {
        // Ignore a response for an account that has since logged out or changed.
        if (qc.getQueryData<User>(ME)?.id === user.id) setUser(user);
      },
      async login(username, password, otp) {
        await cleanup;
        await erasing;
        await finishLogout();
        const result = await api<{ user: User } | { mfaRequired: true }>("/api/auth/login", {
          body: { username, password, otp },
        });
        if ("mfaRequired" in result) return false;
        dropAccountData(qc);
        setUser(result.user, true);
        return true;
      },
      logout,
    }),
    [me.data, me.isPending, qc, setUser, logout, expired],
  );
  return (
    <Ctx.Provider value={value}>
      {cleanupError && (
        <p role="alert" className="bg-danger p-3 text-white">
          Nettoyage local impossible. Ne prête pas cet appareil. Synchronise tes saisies puis efface
          les données du site dans les réglages du navigateur.
        </p>
      )}
      {erased && (
        <p role="alert" className="bg-danger p-3 text-white">
          Appareil déclaré perdu : les données du compte et ses saisies non envoyées ont été
          effacées d’ici.
        </p>
      )}
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
