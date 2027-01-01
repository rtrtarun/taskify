import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import AppRoutes from "./AppRoutes";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { useEffect } from "react";
import { useLiveState, useLiveUpdates } from "./hooks/useLiveUpdates";

const queryClient = new QueryClient();

/** Keeps the live update stream open while a person is signed in. The demo has no server, and keeps polling. */
function LiveUpdates() {
  const { identity } = useAuth();
  useLiveUpdates(!__DEMO__ && identity !== null);
  // The state shows on the root element for tests and tools: live, connecting, or polling.
  const state = useLiveState();
  useEffect(() => {
    document.documentElement.dataset.live = state;
  }, [state]);
  return null;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AuthProvider>
          <LiveUpdates />
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
