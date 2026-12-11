// Pack gratuito "Aquecimento para o Louvor": definição editorial sobre o Training Engine (os exercícios são exercise_templates).
import type { StageCoach } from '../../components/training-engine/pitch-stage';

export const AQUECIMENTO = { slug: 'aquecimento-louvor', title: 'Aquecimento para o Louvor', path: '/aluno/materiais/aquecimento-louvor' } as const;

export type AquecimentoStep = { n: number; slug: string; templateKey: string; title: string; focus: string; active: boolean; bonus?: boolean; coach?: StageCoach; intro?: string };
// Pack exclusivamente de aquecimento vocal (decisão do dono, 01/12): Respiração, BR, MM, VU, MA, staccato NI, controle de alturas e agudos LU (8, como no vídeo) + bônus de divisão vocal.
// Corpo, Dicção e Pronto para ministrar seguem no acervo (aquecimento-templates.ts, catalog 'acervo'), fora do pack.
const intro = (slug: string) => `/foco-verao/minha-voz/audio/aquecimento/intro-${slug}.mp3`;
export const AQUECIMENTO_STEPS: AquecimentoStep[] = [
  { n: 1, slug: 'respiracao', templateKey: 'isca-aq-respiracao', title: 'Respiração de ministração', focus: 'inspire em 4, SSS em 6', active: true, intro: intro('respiracao') },
  { n: 2, slug: 'vibracao-labial', templateKey: 'isca-aq-vibracao-labial', title: 'Vibração de lábios em arpejo', focus: 'lábios soltos, ar contínuo', active: true,
    coach: { instruction: 'Vibração de lábios', syllable: 'BR', harmony: true, prepare: 'Prepare a vibração dos lábios', hint: 'Lábios soltos · ar contínuo · siga a bolinha' }, intro: intro('vibracao-labial') },
  { n: 3, slug: 'boca-chiusa', templateKey: 'isca-aq-boca-chiusa', title: 'Boca chiusa em MM', focus: 'ressonância suave', active: true,
    coach: { instruction: 'Boca chiusa', syllable: 'MM', harmony: true, prepare: 'Lábios fechados, dentes separados', hint: 'Lábios fechados · dentes separados · volume baixo' }, intro: intro('boca-chiusa') },
  { n: 4, slug: 'sustentacao-vu', templateKey: 'isca-aq-sustentacao-vu', title: 'Sustentação em VU', focus: 'nota estável, V ligado ao U', active: true,
    coach: { instruction: 'Sustentação', syllable: 'VU', harmony: true, prepare: 'Prepare o V sonoro', hint: 'V → U na mesma nota · garganta solta' }, intro: intro('sustentacao-vu') },
  { n: 5, slug: 'cinco-notas-ma', templateKey: 'isca-aq-cinco-notas-ma', title: 'Cinco notas em MA', focus: 'mesma vogal, mesmo volume', active: true,
    coach: { instruction: 'Cinco notas', syllable: 'MA', harmony: true, prepare: 'Prepare o MA, boca aberta e solta', hint: 'Mesma vogal · mesmo volume · mais leve no alto' }, intro: intro('cinco-notas-ma') },
  { n: 6, slug: 'staccato-ni', templateKey: 'isca-aq-staccato-ni', title: 'Staccato em NI', focus: 'notas curtas e leves', active: true,
    coach: { instruction: 'Staccato', syllable: 'NI', harmony: true, prepare: 'Leve e curto, sem força', hint: 'Notas curtas · solte entre elas · sem ataque duro' }, intro: intro('staccato-ni') },
  { n: 7, slug: 'controle-alturas', templateKey: 'isca-aq-controle-alturas', title: 'Controle de alturas', focus: 'salto de quinta e descida precisa', active: true,
    coach: { instruction: 'Controle de alturas', syllable: 'NÔ', harmony: true, prepare: 'Mire a primeira nota', hint: 'Salte para a quinta · desça nota por nota' }, intro: intro('controle-alturas') },
  { n: 8, slug: 'agudos-leves', templateKey: 'isca-aq-agudos-leves', title: 'Agudos leves em LU', focus: 'começar no alto, com leveza', active: true,
    coach: { instruction: 'Agudos leves', syllable: 'LU', harmony: true, prepare: 'Comece leve, lá em cima', hint: 'Som de eco · sem empurrar · desça suave' }, intro: intro('agudos-leves') },
  { n: 9, slug: 'ouvir-equipe', templateKey: 'isca-aq-ouvir-equipe', title: 'Bônus · Cantar em três vozes', focus: 'você canta a voz do meio', active: true, bonus: true,
    coach: { instruction: 'Voz do meio', syllable: 'U', prepare: 'Ouça a nota de referência', hint: 'Sua voz no meio · terça acima e abaixo no piano', voices: { upper: 'Voz de cima', student: 'Voz do meio', lower: 'Voz de baixo' } }, intro: intro('ouvir-equipe') },
];
// Pack gratuito genérico (mesma tela aprovada do Aquecimento): texto editorial + passos sobre exercise_templates reais.
export type IscaPack = { slug: string; title: string; path: string; lead: string; trailTitle: string; trailLead: string; progressLabel: string; testReturnLabel: string;
  steps: AquecimentoStep[]; downloads?: { label: string; href: string; hint?: string }[] };
export const AQUECIMENTO_PACK: IscaPack = { ...AQUECIMENTO, steps: AQUECIMENTO_STEPS, trailTitle: 'Sequência de aquecimento', trailLead: 'Faça na ordem: do sopro aos agudos leves.',
  lead: 'Oito aquecimentos com piano, de 1:30 a 2:00 cada. As notas se ajustam à sua voz e sobem e descem meio tom de cada vez, sem forçar.',
  progressLabel: 'Progresso do aquecimento', testReturnLabel: 'Voltar ao Aquecimento' };
export const packStepBySlug = (pack: IscaPack, slug: string) => pack.steps.find((s) => s.slug === slug && s.active) ?? null;
export const packSequence = (pack: IscaPack, slug: string, voz?: string | null) => {
  const q = voz ? `?voz=${voz}` : '';
  const items = pack.steps.filter((s) => s.active).map((s) => ({ n: s.n, title: s.title, href: `${pack.path}/${s.slug}${q}`, bonus: !!s.bonus }));
  return { current: packStepBySlug(pack, slug)?.n ?? 1, items };
};
export const stepBySlug = (slug: string) => AQUECIMENTO_STEPS.find((s) => s.slug === slug && s.active) ?? null;
// Sequência do pack para o player (navegação 1–8 + bônus); preserva a referência vocal escolhida na URL.
export const aquecimentoSequence = (slug: string, voz?: string | null) => {
  const q = voz ? `?voz=${voz}` : '';
  const items = AQUECIMENTO_STEPS.filter((s) => s.active).map((s) => ({ n: s.n, title: s.title, href: `${AQUECIMENTO.path}/${s.slug}${q}`, bonus: !!s.bonus }));
  return { current: stepBySlug(slug)?.n ?? 1, items };
};
