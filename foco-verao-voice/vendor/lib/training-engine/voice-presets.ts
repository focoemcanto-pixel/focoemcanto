// Faixas de referência para quem ainda não fez o teste vocal (iscas gratuitas). Não é classificação definitiva:
// assim que existir tessitura cadastrada (vocal_profiles), ela tem prioridade. Valores conservadores para aquecimento.
import type { Tessitura } from './transpose';

export const VOICE_PRESETS = {
  'masc-grave': { label: 'Masculina · grave', reference: 'baixo', tessitura: { lowMidi: 41, highMidi: 60 } },
  'masc-media': { label: 'Masculina · intermediária', reference: 'barítono', tessitura: { lowMidi: 45, highMidi: 64 } },
  'masc-aguda': { label: 'Masculina · aguda', reference: 'tenor', tessitura: { lowMidi: 48, highMidi: 67 } },
  'fem-grave': { label: 'Feminina · grave', reference: 'contralto', tessitura: { lowMidi: 53, highMidi: 72 } },
  'fem-media': { label: 'Feminina · intermediária', reference: 'mezzo-soprano', tessitura: { lowMidi: 57, highMidi: 76 } },
  'fem-aguda': { label: 'Feminina · aguda', reference: 'soprano', tessitura: { lowMidi: 60, highMidi: 79 } },
} as const satisfies Record<string, { label: string; reference: string; tessitura: Tessitura }>;
export type VoicePresetKey = keyof typeof VOICE_PRESETS;
export const isVoicePreset = (v: unknown): v is VoicePresetKey => typeof v === 'string' && Object.hasOwn(VOICE_PRESETS, v);
export const isIscaTemplate = (key: string) => key.startsWith('isca-');
