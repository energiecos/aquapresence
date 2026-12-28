import { useEffect, useState } from "react";

const key = "aq.pool";
function read() {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false; // private browsing
  }
}

/** Larger text and full contrast for this device, only while a roll call is open (`:root[data-pool]`). */
export function usePoolMode() {
  const [on, setOn] = useState(read);
  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset.pool = "";
    return () => {
      delete document.documentElement.dataset.pool;
    };
  }, [on]);
  return {
    on,
    toggle: () => {
      setOn(!on);
      try {
        localStorage.setItem(key, on ? "0" : "1");
      } catch {
        /* Keep the choice for this call. */
      }
    },
  };
}
