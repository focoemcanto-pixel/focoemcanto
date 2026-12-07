import type { Metadata } from 'next'
import LegalPage from '../legal/LegalPage'

export const metadata: Metadata = {
  title: 'FOCO Video Studio | Foco em Canto',
  description: 'FOCO Video Studio: ferramenta interna da Foco em Canto para produzir e publicar vídeos nos próprios canais do YouTube.',
}

export default function FocoVideoStudioPage() {
  return <LegalPage eyebrow="Aplicativos" title="FOCO Video Studio" intro="Ferramenta interna da Foco em Canto para produzir, revisar e publicar vídeos curtos nos canais do YouTube da própria Foco em Canto, como o canal infantil Melu." updated="7 de dezembro de 2026" sections={[
    { title: 'O que o aplicativo faz', items: [
      'Publica no YouTube os vídeos aprovados manualmente pela equipe, com título, descrição, miniatura, playlist e a marcação "feito para crianças" quando aplicável.',
      'Organiza playlists e metadados dos vídeos do próprio canal.',
      'Lê o YouTube Analytics do próprio canal (visualizações, retenção e receita) para orientar a produção.',
      'Pesquisa vídeos públicos em alta, com busca segura, para inspirar novas ideias originais.',
    ] },
    { title: 'Quem usa', paragraphs: ['Somente a equipe da Foco em Canto, nos canais que ela administra. O aplicativo não é oferecido ao público e não acessa canais de terceiros.'] },
    { title: 'Privacidade e dados do Google', paragraphs: ['O tratamento dos dados do Google e do YouTube está descrito na Política de Privacidade (https://focoemcanto.com/privacy/), seção "Dados do Google e do YouTube". O acesso pode ser revogado em https://security.google.com/settings/security/permissions.'] },
    { title: 'Contato', paragraphs: ['suporte@focoemcanto.com'] },
  ]} />
}
