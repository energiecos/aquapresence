import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";
import { ClubProvider } from "./features/club/ClubProvider";
import { App } from "./App";
import "./index.css";

registerSW({ immediate: true }); // autoUpdate: a new build replaces the shell at the next load

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ClubProvider>
          <App />
        </ClubProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
