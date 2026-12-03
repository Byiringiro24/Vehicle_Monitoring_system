'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type SystemLanguage = 'en' | 'rw' | 'fr' | 'sw' | 'ar';
export type SystemCurrency = 'RWF' | 'USD' | 'EUR' | 'KES' | 'UGX' | 'TZS' | 'BIF' | 'CDF';
export type SystemTheme = 'light' | 'dark' | 'system';

interface PreferencesState {
  language: SystemLanguage;
  currency: SystemCurrency;
  theme: SystemTheme;
  setLanguage: (language: SystemLanguage) => void;
  setCurrency: (currency: SystemCurrency) => void;
  setTheme: (theme: SystemTheme) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      language: 'en',
      currency: 'RWF',
      theme: 'system',
      setLanguage: (language) => set({ language }),
      setCurrency: (currency) => set({ currency }),
      setTheme: (theme) => set({ theme }),
    }),
    { name: 'artic-preferences' }
  )
);
