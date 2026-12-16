"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Options = { title: string; description: string; confirmLabel?: string; danger?: boolean };
type Confirm = (options: Options) => Promise<boolean>;
const Context = createContext<Confirm>(async () => false);
export const useConfirmAction = () => useContext(Context);

export function ActionConfirmationProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<Options>();
  const resolver = useRef<((value: boolean) => void) | undefined>(undefined);
  function finish(value: boolean) {
    resolver.current?.(value);
    resolver.current = undefined;
    setOptions(undefined);
  }
  const confirm: Confirm = async options => new Promise<boolean>(resolve => {
    resolver.current = resolve;
    setOptions(options);
  });
  return <Context.Provider value={confirm}>{children}
    <Dialog open={Boolean(options)} onOpenChange={open => { if (!open) finish(false); }}>
      <DialogContent><DialogHeader><DialogTitle>{options?.title}</DialogTitle>
        <DialogDescription>{options?.description}</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={() => finish(false)}>取消</Button>
          <Button variant={options?.danger ? "destructive" : "default"} onClick={() => finish(true)}>{options?.confirmLabel ?? "确认"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </Context.Provider>;
}
