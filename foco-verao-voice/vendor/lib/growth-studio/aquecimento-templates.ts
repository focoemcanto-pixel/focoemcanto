// Templates do pack "Aquecimento para o Louvor" (fonte: Library/Exercicios/banco.json + pack aprovado draft-1.0).
// Fonte única para a migração e os testes; os valores musicais (padrão, durações, sílaba, BPM) vêm do banco.
const ascDesc = { region: 'warmup', direction: 'up_down', stepSemitones: 1, startAt: 'low', maxPhrases: 24, maxSeconds: 120, beatsPerNote: 1, limits: { low: { anchor: 'tessitura_low', offset: 0 } } };

// Modo guiado (pack aprovado, unidades 1, 7 e 8): texto do passo = narração do passo (Voice Studio), mesmo arquivo por índice.
type G = [text: string, seconds: number, cue?: 'piano' | 'pulse'];
const guided = (slug: string, steps: G[], pulseBpm = 72) => ({ pulseBpm, closingCue: true, steps: steps.map(([text, seconds, cue], i) => ({ text, seconds, cue: cue ?? 'none', audio: `/audio/aquecimento/${slug}/passo-${i + 1}.mp3` })) });
export const GUIDED_STEPS: Record<string, G[]> = {
  corpo: [
    ['Fique em pé, pés na largura do quadril e joelhos destravados.', 12, 'piano'],
    ['Gire os ombros para trás, devagar, três vezes.', 15],
    ['Solte os braços ao lado do corpo.', 10],
    ['Deixe a cabeça fazer um sim pequeno. Não estale o pescoço.', 14],
    ['Agora um não pequeno, com movimentos curtos.', 14],
    ['Abra e feche a boca devagar, como num bocejo leve.', 16],
    ['Mais uma vez, devagar: abra e feche a boca.', 12],
    ['Corpo alinhado e solto, sem postura rígida de palco.', 10],
  ],
  diccao: [
    ['Escolha uma frase curta da música de hoje.', 12, 'piano'],
    ['Fale a frase no ritmo do pulso, articulando bem as consoantes.', 20, 'pulse'],
    ['De novo no pulso: consoantes rápidas, mandíbula solta.', 20, 'pulse'],
    ['Agora fale mais devagar, prolongando as vogais.', 20],
    ['Mais uma vez devagar, com as vogais longas.', 16],
    ['Fale de novo no pulso, até a frase soar clara e natural.', 18, 'pulse'],
  ],
  pronto: [
    ['Respire tranquilamente, sem som. Primeira respiração.', 10, 'piano'],
    ['Segunda respiração, sem pressa.', 10],
    ['Terceira respiração, corpo calmo.', 10],
    ['Lembre com a equipe o tom da primeira música.', 20],
    ['Cante a primeira frase em volume baixo, só para conferir.', 20],
    ['Beba um gole de água em temperatura ambiente.', 15],
    ['Voz aquecida, corpo calmo, atenção na equipe. Entre no ensaio sem pressa.', 12],
  ],
};

export type IscaTemplate = { id: string; key: string; title: string; mode: 'pitch_follow' | 'breath' | 'harmony' | 'guided'; objective: string; spec: Record<string, unknown>; focal_points: string[]; source: string; catalog?: 'aquecimento' | 'acervo' | 'divisao-vocal' };
export const AQUECIMENTO_TEMPLATES: IscaTemplate[] = [
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d00', key: 'isca-aq-respiracao', title: 'Respiração de ministração', mode: 'breath', source: 'respiracao-4-6',
    objective: 'Organizar a entrada e a saída do ar antes de cantar: inspire em 4, solte em SSS por 6.',
    spec: { sound: 'S', inhaleSec: 4, exhaleSec: 6, restSec: 2, repetitions: 8 },
    focal_points: ['Costelas abrem para os lados na inspiração, sem subir os ombros.', 'O ar sai em SSS contínuo e calmo, sem empurrar; encurte a contagem se faltar fôlego.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d01', key: 'isca-aq-vibracao-labial', title: 'Vibração de lábios em arpejo', mode: 'pitch_follow', source: 'vibracao-labios-br-arpejo',
    objective: 'Aquecer com lábios soltos e ar contínuo, acompanhando o arpejo sem empurrar.',
    spec: { ...ascDesc, baseBpm: 88, pattern: [0, 4, 7, 4, 0], noteBeats: [1, 1, 1, 1, 2], restBeats: 1, syllable: 'BR' },
    focal_points: ['Lábios soltos e ar contínuo; o som acompanha o arpejo sem empurrar.', 'Se os lábios travarem, apoie os dedos nas bochechas ou troque por um "ZZZ" leve.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d02', key: 'isca-aq-boca-chiusa', title: 'Boca chiusa em MM', mode: 'pitch_follow', source: 'boca-chiusa-mm-desce',
    objective: 'Encontrar uma ressonância suave antes das vogais, com três notas que descem.',
    spec: { ...ascDesc, baseBpm: 76, pattern: [4, 2, 0], noteBeats: [1, 1, 2], syllable: 'MM' },
    focal_points: ['Lábios fechados, dentes separados, volume baixo e mandíbula solta.', 'Vibração leve é suficiente: não aperte a garganta para sentir mais.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d03', key: 'isca-aq-cinco-notas-ma', title: 'Cinco notas em MA', mode: 'pitch_follow', source: 'aquecimento-5-notas-ma',
    objective: 'Levar a ressonância do MM para uma vogal aberta, com alvo sonoro claro.',
    spec: { ...ascDesc, baseBpm: 92, pattern: [0, 2, 4, 2, 0], noteBeats: [1, 1, 1, 1, 2], syllable: 'MA', limits: { low: { anchor: 'tessitura_low', offset: 1 } } },
    focal_points: ['Mesma vogal e mesmo volume em todas as notas.', 'Nas notas mais altas, cante mais leve.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d04', key: 'isca-aq-ouvir-equipe', title: 'Ouvir a equipe', mode: 'harmony', source: 'escuta-3-vozes-terca', catalog: 'divisao-vocal',
    objective: 'Cantar a voz do meio em três vozes, com uma terça acima e outra abaixo no piano.',
    spec: { melodyDegrees: [4, 5, 4, 3, 2], interval: 'third', direction: 'below', syllable: 'U', baseBpm: 72, beatsPerNote: 1, noteBeats: [1, 1, 1, 1, 2], region: 'warmup', playHarmony: true, lowerVoice: true, phrases: 12, restBeats: 2 },
    focal_points: ['Ouça a nota de referência antes de começar.', 'Se for difícil, abaixe as outras vozes e aumente aos poucos.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d05', key: 'isca-aq-corpo', title: 'Corpo pronto para servir', mode: 'guided', source: 'pack draft-1.0 · unidade 1', catalog: 'acervo',
    objective: 'Observar a postura e relaxar ombros, pescoço e mandíbula antes de aquecer a voz.', spec: guided('corpo', GUIDED_STEPS.corpo),
    focal_points: ['Corpo alinhado e solto, sem postura rígida de palco.', 'Movimentos pequenos; não estale o pescoço.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d06', key: 'isca-aq-diccao', title: 'Dicção da letra', mode: 'guided', source: 'pack draft-1.0 · unidade 7', catalog: 'acervo',
    objective: 'Deixar consoantes claras para a congregação entender a letra.', spec: guided('diccao', GUIDED_STEPS.diccao),
    focal_points: ['Consoantes rápidas e vogais longas; a letra é a mensagem.', 'Articular não é tensionar: lábios e língua ágeis, pescoço solto.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d07', key: 'isca-aq-pronto', title: 'Pronto para ministrar', mode: 'guided', source: 'pack draft-1.0 · unidade 8', catalog: 'acervo',
    objective: 'Fechar o aquecimento com calma e atenção ao que vai ser cantado.', spec: guided('pronto', GUIDED_STEPS.pronto),
    focal_points: ['Voz aquecida, corpo calmo e atenção na equipe.', 'Evite gritar ou falar alto logo depois do aquecimento.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d08', key: 'isca-aq-controle-alturas', title: 'Controle de alturas', mode: 'pitch_follow', source: 'proposta aprovada 01/12 (Dó–Sol–Fá–Mi–Ré–Dó)', catalog: 'aquecimento',
    objective: 'Treinar a precisão das alturas: salto de quinta para cima e descida nota por nota, sem escorregar.',
    spec: { ...ascDesc, baseBpm: 80, pattern: [0, 7, 5, 4, 2, 0], noteBeats: [1, 1, 1, 1, 1, 2], syllable: 'NÔ' },
    focal_points: ['Pense na nota antes de cantar: mire o alto da quinta sem deslizar.', 'Na descida, cada nota no lugar, com o mesmo som leve.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d09', key: 'isca-aq-agudos-leves', title: 'Agudos leves em LU', mode: 'pitch_follow', source: 'proposta revisada 01/12 (descida de quinta em LU)', catalog: 'aquecimento',
    objective: 'Preparar os agudos com leveza: começar no alto, suave, e descer até a base.',
    spec: { region: 'tessitura', baseBpm: 80, pattern: [7, 5, 4, 2, 0], noteBeats: [1, 1, 1, 1, 2], syllable: 'LU', beatsPerNote: 1, direction: 'up_down', stepSemitones: 1, startAt: 'low', maxPhrases: 24, maxSeconds: 120, restBeats: 1,
      limits: { low: { anchor: 'tessitura_low', offset: 4 }, high: { anchor: 'tessitura_high', offset: -1 } } },
    focal_points: ['Som leve, como um eco; no alto, quase um sopro.', 'Nunca empurre: se apertar, cante mais baixo ou só escute aquela frase.'] },
  // Titze (semi-ocluídos/ataque leve), NATS e revisão SciELO — fundamentação enviada pelo dono em 01/12.
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d10', key: 'isca-aq-sustentacao-vu', title: 'Sustentação em VU', mode: 'pitch_follow', source: 'dono 01/12 (Titze, NATS, SciELO)', catalog: 'aquecimento',
    objective: 'Sustentar a nota com estabilidade: V sonoro ligado à vogal U, na mesma altura.',
    spec: { region: 'warmup', baseBpm: 80, pattern: [0, 0], noteBeats: [1, 5], noteLabels: ['V', 'U'], syllable: 'VU', beatsPerNote: 1, direction: 'up_down', stepSemitones: 1, phrases: 15, restBeats: 2 },
    focal_points: ['Comece no V sonoro e passe suave para o U, sem mudar a nota.', 'Garganta solta; respire entre as frases.'] },
  { id: '7d9a3c1e-2b4f-4c8a-9e1d-5f6a7b8c9d11', key: 'isca-aq-staccato-ni', title: 'Staccato em NI', mode: 'pitch_follow', source: 'dono 01/12 (Titze, NATS, SciELO)', catalog: 'aquecimento',
    objective: 'Aquecer com notas curtas e leves, separadas com suavidade, sem ataque duro.',
    spec: { region: 'warmup', baseBpm: 80, pattern: [0, 4, 7, 7, 7, 4, 0], articulation: 0.5, syllable: 'NI', beatsPerNote: 1, direction: 'up_down', stepSemitones: 1, phrases: 15, restBeats: 1, limits: { low: { anchor: 'tessitura_low', offset: 0 }, high: { anchor: 'tessitura_high', offset: -1 } } },
    focal_points: ['Notas curtas e leves; não precisa cantar forte.', 'Separe com suavidade, sem golpe de glote.'] },
];
