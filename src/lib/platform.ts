import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getAppPlatform } from "./api";
import type { AppPlatform } from "../types/ipc";

/** Capability-aware platform value. Never use `isTauri()` as a desktop proxy. */
export function usePlatform(): AppPlatform {
  const [platform, setPlatform] = useState<AppPlatform>(() => (isTauri() ? "desktop" : "browser"));

  useEffect(() => {
    let active = true;
    void getAppPlatform().then((value) => {
      if (active) {
        setPlatform(value);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return platform;
}

export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() =>
    typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)").matches : false,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(pointer: coarse)");
    const onChange = (event: MediaQueryListEvent) => setCoarse(event.matches);
    setCoarse(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return coarse;
}
