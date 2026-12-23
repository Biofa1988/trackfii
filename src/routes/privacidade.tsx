import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/app/LegalPage";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de privacidade — TrackFii" },
      { name: "description", content: "Como o TrackFii coleta, usa e protege seus dados pessoais, conforme a LGPD." },
      { property: "og:title", content: "Política de privacidade — TrackFii" },
      { property: "og:description", content: "Como o TrackFii coleta, usa e protege seus dados pessoais, conforme a LGPD." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Privacidade,
});

function Privacidade() {
  return (
    <LegalPage title="Política de privacidade" updated="23/12/2026">
      <p>
        Esta política explica como o <strong>TrackFii</strong> trata seus dados pessoais, em conformidade com a Lei Geral de Proteção de Dados (Lei
        nº 13.709/2018 — LGPD).
      </p>
      <h2>Dados que coletamos</h2>
      <ul>
        <li><strong>Conta:</strong> e-mail e, se você entrar com Google, nome e foto fornecidos pelo Google.</li>
        <li><strong>Carteira:</strong> fundos, operações de compra e venda, proventos, metas e alertas que você cadastra.</li>
        <li><strong>Perguntas ao TrackFii AI:</strong> o texto das suas perguntas, o histórico recente da conversa e um resumo da sua carteira, enviados ao provedor de IA configurado apenas para gerar a resposta.</li>
      </ul>
      <p>Não pedimos CPF, dados bancários, dados de cartão ou acesso à sua corretora. O TrackFii é gratuito e sem planos, então não há cobrança nem dados de pagamento. Senhas nunca são armazenadas pelo TrackFii: o login é feito por um serviço de autenticação seguro.</p>
      <h2>Como usamos</h2>
      <ul>
        <li>Calcular patrimônio, rentabilidade, proventos e alertas da sua carteira.</li>
        <li>Responder às suas perguntas no assistente de IA.</li>
        <li>Não vendemos nem compartilhamos seus dados para publicidade.</li>
      </ul>
      <h2>Inteligência artificial</h2>
      <p>
        O TrackFii AI usa primeiro o Google Gemini (camada gratuita) e, como alternativa, o gateway de IA do Lovable. Enviamos apenas a sua pergunta, o
        histórico recente da conversa e um resumo dos dados da sua carteira (fundos, quantidades, preços médios, proventos, metas, alertas e indicadores
        públicos). Não enviamos seu e-mail nem sua senha. Se nenhum provedor estiver disponível, o resumo é gerado localmente no servidor do app, sem IA
        externa. Os provedores podem processar esses dados fora do Brasil e aplicar suas próprias políticas de privacidade; por isso, não inclua
        informações pessoais sensíveis nas perguntas.
      </p>
      <h2>Segurança</h2>
      <p>
        Os dados trafegam com criptografia (HTTPS) e ficam armazenados com criptografia em repouso. Cada registro é protegido por regras de acesso no banco
        de dados: só você consegue ver e alterar a sua carteira. O relatório mensal em PDF é gerado localmente no seu navegador e não é enviado a
        servidores do TrackFii.
      </p>
      <h2>Fontes de dados de mercado</h2>
      <p>Cotações vêm da B3, com Yahoo Finance e brapi como alternativas, indicadores do Fundamentus e documentos do sistema Fundos.NET da B3. Esses serviços não recebem seus dados pessoais.</p>
      <h2>Seus direitos</h2>
      <p>
        Você pode acessar, corrigir e excluir seus dados a qualquer momento. Para apagar tudo, use <strong>Menu → Excluir minha conta</strong> dentro do app:
        sua carteira, operações, proventos, metas, alertas e login são removidos de forma definitiva.
      </p>
    </LegalPage>
  );
}
