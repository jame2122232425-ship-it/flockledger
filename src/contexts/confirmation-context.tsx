"use client";

import { createContext, useContext, useState, useCallback, ReactNode } from "react";
import { ConfirmationDialog, ConfirmationConfig } from "@/components/confirmation-dialog";

interface ConfirmationContextType {
  show: (conf: ConfirmationConfig) => void;
}

const ConfirmationContext = createContext<ConfirmationContextType | null>(null);

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ConfirmationConfig | null>(null);

  const show = useCallback((conf: ConfirmationConfig) => {
    setConfig(conf);
  }, []);

  const handleClose = useCallback(() => setConfig(null), []);

  return (
    <ConfirmationContext.Provider value={{ show }}>
      <ConfirmationDialog config={config} onClose={handleClose} />
      {children}
    </ConfirmationContext.Provider>
  );
}

export function useConfirmation() {
  const context = useContext(ConfirmationContext);
  if (!context) {
    throw new Error("useConfirmation must be used within a ConfirmationProvider");
  }
  return context;
}
