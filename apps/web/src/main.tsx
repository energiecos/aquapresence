import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { registerSW } from "virtual:pwa-register";
import { Button } from "./components/ui/Button";
import { ClubProvider } from "./features/club/ClubProvider";
import { App } from "./App";
import "./index.css";

registerSW({ immediate: true }); // autoUpdate: a new build replaces the shell at the next load

const queryClient = new QueryClient();

/** Otherwise the router shows its own page, in English, with the details of the error. */
const Crash = () => (
  <main role="alert" className="mx-auto max-w-lg space-y-4 p-6">
    <h1 className="text-xl font-bold">L’application a rencontré un problème</h1>
    <p>Les appels enregistrés restent sur cet appareil.</p>
    <Button onClick={() => window.location.reload()}>Recharger</Button>
  </main>
);

// Only a router made this way can hold back a change of page (useBlocker, in Layout).
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <ClubProvider>
        <App />
      </ClubProvider>
    ),
    errorElement: <Crash />,
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
