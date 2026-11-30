"use client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/i18n/I18nProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 2000, retry: 1 } } }),
  );
  return (
    // Dark by default; the header toggle saves "light"/"dark" to localStorage.
    // The anti-flash script is text/javascript on the server and text/plain on
    // the client, so React 19 doesn't warn about rendering a <script> (Next's
    // "preventing flash before hydration" guide).
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
      scriptProps={{ type: typeof window === "undefined" ? "text/javascript" : "text/plain" }}
    >
      <I18nProvider>
        <QueryClientProvider client={client}>
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster richColors position="top-center" closeButton />
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
