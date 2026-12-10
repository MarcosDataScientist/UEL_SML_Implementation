/**
 * n8n Code Node (JavaScript): Session Mini-Memory Router & Cluster Expansion Handler
 * Author: Marcos Vinicius Beregula Ferreira (UEL - LABGEP / NIGEP)
 *
 * Architecture Role (Pre-SLM Node):
 *   Replaces n8n's native LangChain 'Simple Memory' (Window Buffer Memory) to prevent:
 *     1. Context window overflow on CPU-bound SLMs (4,096 token limit).
 *     2. Cross-turn prompt contamination during tool calling.
 *     3. Redundant SLM/database calls when the user simply selects a K-Medoids cluster.
 *
 * Placement in n8n Workflow:
 *   [Webhook] ---> [Session Mini-Memory Router (THIS NODE)] ---> [IF: route_to_slm?]
 *                                                                   |-- true  --> [SLM Agent / Postgres]
 *                                                                   |-- false --> [Respond to Webhook]
 */

const SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes session expiration
const MAX_REFINEMENT_TURNS = 3;        // Auto-reset after 3 turns to avoid context contamination

// Initialize or retrieve global static memory store inside n8n V8 engine
// Note: n8n does not persist $getWorkflowStaticData('global') in 'manual' Editor Chat mode,
// so we mirror the session map in globalThis.__SLM_SESSIONS__ to support BOTH manual Chat UI and production Webhooks!
const staticData = $getWorkflowStaticData('global');
if (!globalThis.__SLM_SESSIONS__) {
  globalThis.__SLM_SESSIONS__ = staticData.sessions || {};
}
staticData.sessions = globalThis.__SLM_SESSIONS__;

const now = Date.now();

// Garbage collection: purge expired sessions to keep RAM footprint near zero
for (const [sid, sess] of Object.entries(staticData.sessions)) {
  if (!sess || (now - (sess.updatedAt || 0)) > SESSION_TTL_MS) {
    delete staticData.sessions[sid];
  }
}

// Extract incoming payload (from Load Session Memory Postgres node, Webhook, or Chat Trigger)
const inputItem = $input.first() ? $input.first().json : {};
const body = inputItem.body || inputItem;
const sessionId = String(inputItem.sessionId || body.sessionId || 'default-session').trim();
const rawMessage = String(inputItem.rawMessage || body.message || body.chatInput || inputItem.message || inputItem.chatInput || '').trim();
const normalizedMsg = rawMessage.toLowerCase();

// Retrieve session state from PostgreSQL slm_session_memory (if present) or fallback to staticData
let dbClusters = inputItem.db_clusters || null;
if (typeof dbClusters === 'string') {
  try { dbClusters = JSON.parse(dbClusters); } catch (_) { dbClusters = null; }
}

let session = (inputItem.db_last_term !== undefined || inputItem.db_clusters !== undefined)
  ? {
      sessionId,
      lastTerm: inputItem.db_last_term || null,
      turnCount: Number(inputItem.db_turn_count || 0),
      clusters: Array.isArray(dbClusters) ? dbClusters : null,
      updatedAt: now
    }
  : (staticData.sessions[sessionId] || {
      sessionId,
      lastTerm: null,
      turnCount: 0,
      clusters: null,
      updatedAt: now
    });

// Helper: Format budget items into a deterministic Markdown list without calling the SLM
function formatDeterministicTable(items, headerTitle) {
  const blocks = items.map((item, idx) => {
    const codigo = item.codigo || '-';
    const descricao = item.descricao || '-';
    const titulo = item.titulo && String(item.titulo).trim() ? String(item.titulo).trim() : '-';
    const detalhe = item.detalhe && String(item.detalhe).trim() ? String(item.detalhe).trim() : '-';
    return [
      `**${idx + 1}. Código: \`${codigo}\`**  `,
      `• **Descrição:** ${descricao}  `,
      `• **Título:** ${titulo}  `,
      `• **Detalhe:** ${detalhe}`
    ].join('\n');
  });

  return (
    `${headerTitle} (**${items.length} registros encontrados**):\n\n` +
    blocks.join('\n\n---\n\n') +
    `\n\n---\nAlgum corresponde ao que você precisa? Digite outra palavra-chave para nova busca.`
  );
}

// -----------------------------------------------------------------------------
// CASE 1: Explicit Context Reset Command
// -----------------------------------------------------------------------------
const resetPattern = /^(reiniciar|limpar|reset|nova busca|recomeçar|recomecar|cancelar|outro assunto)$/i;
if (resetPattern.test(normalizedMsg)) {
  delete staticData.sessions[sessionId];
  return [{
    json: {
      route_to_slm: false,
      acao_memoria: 'contexto_reiniciado',
      sessionId,
      save_last_term: '',
      save_turn_count: 0,
      save_clusters_json: 'null',
      output: 'Contexto da conversa reiniciado com sucesso. Digite a palavra-chave ou código da natureza de despesa que deseja pesquisar.'
    }
  }];
}

// -----------------------------------------------------------------------------
// CASE 1B: Negative Feedback ("nenhum corresponde", "não é esse", etc.)
// -----------------------------------------------------------------------------
const noMatchPattern = /^(?:nenhum(?:a)?(?:\s+(?:deles|desses|dessas|corresponde|serve|serviu|é\s+esse|e\s+esse|bate))?|n[ãa]o\s+(?:corresponde(?:\s+ao\s+que\s+(?:preciso|procuro|quero))?|serviu|serve|encontrei|[ée]\s+(?:esse|essa|este|esta|nenhum)))\b[!?.\s]*$/i;
if (noMatchPattern.test(normalizedMsg)) {
  session.clusters = null;
  session.updatedAt = now;
  staticData.sessions[sessionId] = session;

  return [{
    json: {
      route_to_slm: false,
      acao_memoria: 'refinamento_solicitado',
      sessionId,
      save_last_term: session.lastTerm || '',
      save_turn_count: session.turnCount || 0,
      save_clusters_json: 'null',
      output: 'Entendi — nenhuma das opções anteriores atendeu. Tente descrever de outra forma com uma palavra-chave mais específica (ex.: material ou serviço, Pessoa Física/Jurídica), informar um código parcial, ou digitar "reiniciar" para iniciar nova busca.\n\nExemplos: Material de Expediente, Serviço de limpeza Pessoa Física, Manutenção de bens imóveis, Cartão combustível, 3.3.90.30'
    }
  }];
}

// -----------------------------------------------------------------------------
// CASE 1C: Direct Greeting or Help Intent (0 SLM tokens, ~50ms)
// -----------------------------------------------------------------------------
const greetingPattern = /^(?:oi+|ol[áa]+|e\s*a[íi]|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem|td\s+bem|obrigad[oa]|valeu)[!?.\s]*$/i;
const helpPattern = /^(?:ajuda|socorro|menu|in[íi]cio|inicio|o\s+que\s+voc[êe]\s+faz|como\s+(?:funciona|fa[çc]o|usar|pesquisar)|o\s+que\s+[ée]\s+natureza\s+de\s+despesa)[!?.\s]*$/i;
const isGreeting = greetingPattern.test(normalizedMsg);
const isHelp = !rawMessage || helpPattern.test(normalizedMsg);
if (isGreeting || isHelp) {
  return [{
    json: {
      route_to_slm: false,
      acao_memoria: isGreeting ? 'saudacao_direta' : 'ajuda_direta',
      sessionId,
      save_last_term: session.lastTerm || '',
      save_turn_count: session.turnCount || 0,
      save_clusters_json: session.clusters ? JSON.stringify(session.clusters) : 'null',
      output: 'Escreva palavras-chave para a natureza de despesa ou código parcial ou integral:\n\nExemplos: Gasolina, Material gráfico, Serviço de limpeza predial Pessoa Física, Serviços de terceiros Pessoa Jurídica, Software de Gestão, Reforma de Telhado, Papel, 3.3.90.30, 339030, 339'
    }
  }];
}

// -----------------------------------------------------------------------------
// CASE 2: User Selects a K-Medoids Cluster Option (e.g., "1", "opção 2", "grupo 3")
// -----------------------------------------------------------------------------
if (Array.isArray(session.clusters) && session.clusters.length > 0) {
  const choiceMatch = normalizedMsg.match(
    /^(?:op[cç][aã]o|grupo|item|topico|tópico|numero|número|quero o|quero a|ver o|ver a|abrir)?\s*([1-9])\b/i
  );

  if (choiceMatch) {
    const chosenGroupNum = parseInt(choiceMatch[1], 10);
    const chosenCluster = session.clusters.find(c => c.grupo === chosenGroupNum);

    if (chosenCluster && Array.isArray(chosenCluster.membros)) {
      const header = `Exibindo itens do **Grupo ${chosenCluster.grupo}** (${chosenCluster.descricaoGrupo})`;
      const responseText = formatDeterministicTable(chosenCluster.membros, header);

      // Keep clusters in session so the user can also inspect other options (e.g., "2" then "3")!
      session.turnCount += 1;
      session.updatedAt = now;
      staticData.sessions[sessionId] = session;

      return [{
        json: {
          route_to_slm: false,
          acao_memoria: 'expansao_cluster_direta',
          sessionId,
          grupoEscolhido: chosenGroupNum,
          totalItensGrupo: chosenCluster.membros.length,
          save_last_term: session.lastTerm || '',
          save_turn_count: session.turnCount,
          save_clusters_json: JSON.stringify(session.clusters),
          output: responseText
        }
      }];
    }
  }
}

// -----------------------------------------------------------------------------
// CASE 3: Incremental Refinement vs. Auto-Reset on Turn Limit / New Topic
// -----------------------------------------------------------------------------
const refinementPrefixPattern = /^(mas\s+|só\s+|so\s+|apenas\s+|somente\s+|especificamente\s+|para\s+|de\s+|do\s+|da\s+|tipo\s+|exceto\s+)/i;
const isShortRefinement = Boolean(
  session.lastTerm &&
  session.turnCount < MAX_REFINEMENT_TURNS &&
  refinementPrefixPattern.test(normalizedMsg) &&
  !/^(oi|olá|ola|bom dia|boa tarde|boa noite|ajuda|socorro)\b/i.test(normalizedMsg) &&
  !/^\d/.test(normalizedMsg)
);

let messageForSlm = rawMessage;
let memoryAction = 'nova_busca_limpa';

if (isShortRefinement && !normalizedMsg.includes(session.lastTerm.toLowerCase())) {
  // Lightweight context injection: combines previous search term with short modifier (~5 tokens total)
  const cleanModifier = rawMessage.replace(/^(?:(?:mas|só|so|apenas|somente|especificamente|para|de|do|da|tipo)\s+)+/i, '').trim();
  messageForSlm = `${session.lastTerm} ${cleanModifier}`.trim();
  session.turnCount += 1;
  memoryAction = 'refinamento_incremental';
} else {
  // Auto-reset session state to prevent cross-turn contamination in the SLM
  const prevTurnCount = session.turnCount || 0;
  session = {
    sessionId,
    lastTerm: null,
    turnCount: 1,
    clusters: null,
    updatedAt: now
  };
  if (prevTurnCount >= MAX_REFINEMENT_TURNS) {
    memoryAction = 'auto_reset_limite_turnos';
  }
}

const NATUREZA_SYSTEM_PROMPT = `Você extrai termos de busca de Natureza de Despesa pública (SEFA-PR).
Responda SOMENTE JSON válido no formato {"intencao":"busca|saudacao|ajuda","termo1":"...","termo2":"...","termo3":""}.

Regras obrigatórias:
1. Ignore verbos e palavras funcionais ("quero","preciso","comprar","contratar","adquirir","de","da","do","para").
2. Use substantivos no singular, minúsculas, sem acentos e corrija erros de ortografia ("cerviso de limpesa" -> "limpeza").
3. Códigos numéricos ("3.3.90.30","339030","339"): mantenha o código em termo1, repita em termo2 e deixe termo3="".
4. Sinônimos oficiais SEFA-PR (converta para o termo real do catálogo):
- gasolina, diesel, etanol, álcool, abastecimento -> termo1="combustivel", termo2="combustivel", termo3=""
- reforma, reforma de telhado, telhado, conserto predial -> termo1="manutencao", termo2="imoveis", termo3=""
- papel -> termo1="papel", termo2="expediente", termo3=""
- caneta, lápis, borracha, papel a4, material de escritório -> termo1="expediente", termo2="material", termo3=""
- computador, notebook, laptop -> termo1="informatica", termo2="dados", termo3=""
- impressora, scanner, copiadora -> termo1="impressao", termo2="equipamento", termo3=""
- água, galão de água -> termo1="agua", termo2="esgoto", termo3=""
- luz, energia elétrica -> termo1="energia", termo2="eletrica", termo3=""
- internet, fibra óptica, link de dados -> termo1="comunicacao", termo2="dados", termo3=""
- viagem, passagem aérea ou terrestre -> termo1="passagem", termo2="passagem", termo3=""
- café, açúcar, copo, lanche -> termo1="alimentacao", termo2="copa", termo3=""
- limpeza predial, faxina -> termo1="limpeza", termo2="limpeza", termo3=""
- material gráfico -> termo1="grafico", termo2="grafico", termo3=""
5. Para um único conceito sem qualificadores extras, repita termo1 em termo2 e deixe termo3="".
6. Preencha termo2 diferente ou termo3 apenas quando houver outro qualificador essencial (ex.: "equipamento de informática" -> termo1="equipamento", termo2="informatica", termo3=""; "equipamento informatica locação" -> termo1="equipamento", termo2="informatica", termo3="locacao"; "serviços de terceiros pessoa jurídica" -> termo1="terceiros", termo2="juridica", termo3="").
7. Nunca invente "seil", "seti" ou siglas que não existem na mensagem.`;

function buildOllamaRequestBody(userMessage) {
  return {
    model: 'qwen2.5-budget:1.5b',
    stream: false,
    keep_alive: '30m',
    format: {
      type: 'object',
      properties: {
        intencao: { type: 'string', enum: ['busca', 'saudacao', 'ajuda'] },
        termo1: { type: 'string' },
        termo2: { type: 'string' },
        termo3: { type: 'string' }
      },
      required: ['intencao', 'termo1', 'termo2', 'termo3'],
      additionalProperties: false
    },
    options: { temperature: 0.0, num_ctx: 2048 },
    messages: [
      { role: 'system', content: NATUREZA_SYSTEM_PROMPT },
      { role: 'user', content: userMessage }
    ]
  };
}

session.updatedAt = now;
staticData.sessions[sessionId] = session;

return [{
  json: {
    route_to_slm: true,
    acao_memoria: memoryAction,
    sessionId,
    original_message: rawMessage,
    message: messageForSlm,
    turn_count: session.turnCount,
    save_last_term: session.lastTerm || '',
    save_turn_count: session.turnCount,
    save_clusters_json: 'null',
    ollama_body: buildOllamaRequestBody(messageForSlm)
  }
}];
