# Roadmap

- [x] Carteira de FIIs (compras/vendas, preço médio, segmento, preço manual)
- [x] Proventos (registro, gráfico 12 meses, renda estimada)
- [x] Resumo com gráficos (patrimônio, segmentos, maiores posições)
- [x] Metas de renda e alertas de preço
- [x] Login (e-mail, Google, Lovable)
- [x] Cotações automáticas via brapi com o token fornecido pelo usuário
- [x] Renomear o app para TrackFii
- [x] Cotações em tempo real da B3 (atualização mais frequente, inclui tickers dos alertas)
- [x] Ícone do app + instalação na tela inicial (baixar o app)
- [x] Corrigir rolagem lateral da Carteira no celular

## Fase 2 (pedido "Retificando meu pedido")
- [x] Dados de mercado dos FIIs (DY, P/VP, liquidez, vacância, segmento) com cache
- [x] Tela de cada FII (indicadores, histórico de proventos, fatos relevantes)
- [x] Ranking de FIIs com filtros, busca e paginação
- [x] Radar de oportunidades com score próprio
- [x] Fatos relevantes (da carteira e do mercado)
- [x] Alertas por DY mínimo, P/VP alvo e oscilação diária
- [x] Assistente TrackFii AI
- [x] Privacidade, termos e exclusão de conta (LGPD)
- [ ] Alertas por e-mail (aguardando o usuário configurar o domínio de envio)

## Fase 3
- [x] Exportação CSV da carteira para a B3
- [x] Relatório IRPF (proventos isentos, ganho de capital e exportação CSV)
- [x] Comparação com o IFIX no Resumo (12 meses, retorno total)
- [x] Painel administrativo (usuários, cache de mercado, sincronizações, atualização forçada)
- [x] Modelo 100% gratuito, sem planos nem assinaturas
- [x] Proventos a receber (anunciados + previsão do próximo pagamento)
- [x] Importação da planilha da B3 (posição ou histórico, .xlsx/.csv, tipo do fundo identificado)
- [x] Preço teto por DY alvo (Carteira, Radar e página do FII) e retorno total com proventos
- [x] Gráfico “Proventos por mês” do Resumo puxando os últimos 12 meses dos fundos automaticamente
- [x] Cartões do Resumo (renda mensal, proventos 12m, yield on cost) usando os proventos pagos pelos fundos
- [x] Painel admin: busca, ordenação, paginação e “última atividade” real por usuário
- [x] Categorias padronizadas dos ativos (Papel, Tijolo, Desenvolvimento, FOF, Híbrido, Fiagro) com migração dos tipos antigos
- [x] Simulador de aporte na Carteira: prazo/aporte para a meta de renda e plano de compras em cotas inteiras (proporcional, igual ou só até o preço teto)
- [ ] Bloqueado/decisão do usuário: login Microsoft, push

## Fase 4 (confiabilidade dos dados)
- [x] Validação de compras, vendas (inclusive venda maior que a posição na data) e proventos antes de gravar
- [x] Rótulo de confiança das cotações (provedor, atraso do Yahoo, fechamento e preço manual)
- [x] Backup e restauração dos dados do usuário em JSON, com backup automático antes de restaurar
- [x] Limite de uso por usuário nas consultas externas e no TrackFii AI
