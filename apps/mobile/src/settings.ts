import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_SETTINGS, type VerdictSettings } from "@rs/core";
import { sanitizeSettings } from "./settings-validate";
import { useCallback, useEffect, useState } from "react";

const KEY = "verdict-settings-v1";

/**
 * Reads stored settings text. A missing, damaged, empty or wrongly shaped value is the starting settings, never a
 * crash: this runs on launch, before any screen can show a stuck state. Exported so the repair rule is tested.
 */
export function parseSettings(raw: string | null | undefined): VerdictSettings {
  if (!raw) return DEFAULT_SETTINGS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_SETTINGS;
  return sanitizeSettings(parsed as Partial<VerdictSettings>, DEFAULT_SETTINGS);
}

export async function loadSettings(): Promise<VerdictSettings> {
  try {
    return parseSettings(await AsyncStorage.getItem(KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: VerdictSettings): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
}

export function useVerdictSettings() {
  const [settings, setSettings] = useState<VerdictSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void loadSettings().then((s) => {
      setSettings(s);
      setLoaded(true);
    });
  }, []);
  const update = useCallback(async (next: VerdictSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);
  return { settings, loaded, update };
}
