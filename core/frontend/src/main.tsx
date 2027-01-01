import "@fontsource-variable/vazirmatn";
import "./styles/index.css";
import "./styles/admin.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { BrandProvider } from "./hooks/useBrand";
import BootScreen, { ErrorBoundary } from "./components/BootScreen";
import WelcomeOverlay from "./components/motion/WelcomeOverlay";
import { ToastProvider } from "./components/ui/Toast";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrandProvider>
        <BrowserRouter>
          <AuthProvider>
            <ToastProvider>
              <ErrorBoundary>
                <App />
              </ErrorBoundary>
              <WelcomeOverlay />
              <BootScreen />
            </ToastProvider>
          </AuthProvider>
        </BrowserRouter>
      </BrandProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
