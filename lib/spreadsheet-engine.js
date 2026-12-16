/**
 * Moov Orçamento Studio — SpreadsheetEngine (100% JS Offline)
 * - Importa CSV, TSV, texto colado do Excel/Cortecloud e XLSX (via JSZip)
 * - Extrai materiais (chapas MDF estimadas) e ferragens dos módulos OBJ
 * - Calcula totais por categoria, Central, Frete, Mão de Obra, Markup e Impostos
 * - Exporta CSV (PT-BR), XLSX nativo (com fórmulas) e PDF vetorial A4
 */
(function (root) {
  'use strict';

  const CATEGORIES = [
    { id: 'central_materiais', label: 'Chapas MDF e Fitas (Central)', short: 'MDF / Central' },
    { id: 'central_servicos', label: 'Corte, Usinagem e Fitagem (Central)', short: 'Corte / Usinagem' },
    { id: 'ferragens', label: 'Ferragens, Fixadores e Acessórios', short: 'Ferragens' },
    { id: 'iluminacao', label: 'Iluminação e LED', short: 'Iluminação' },
    { id: 'eletrica', label: 'Materiais Elétricos', short: 'Elétrica' },
    { id: 'insumos', label: 'Insumos, Colas e Fitas Extras', short: 'Insumos' },
    { id: 'vidro_aluminio', label: 'Portas de Vidro / Alumínio', short: 'Vidro / Alumínio' },
    { id: 'servicos', label: 'Serviços Complementares', short: 'Serviços' },
    { id: 'outros', label: 'Outros Itens', short: 'Outros' }
  ];

  const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

  /* ==========================================================================
   * 1. UTILITÁRIOS NUMÉRICOS, TEXTO E FORMATAÇÃO PT-BR
   * ========================================================================== */
  function parseBRNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    let s = String(val || '').trim();
    if (!s) return 0;
    // Remove prefixos monetários e sufixos comuns (ex: "R$ 63,50 (par)", "4 pares", "1 cx (500 un.)")
    s = s.replace(/R\$/gi, '').trim();
    const m = s.match(/-?\d{1,3}(?:\.\d{3})*(?:,\d+)?|-?\d+(?:[.,]\d+)?/);
    if (!m) return 0;
    let numStr = m[0];
    if (numStr.includes(',') && numStr.includes('.')) {
      if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
        numStr = numStr.replace(/\./g, '').replace(',', '.');
      } else {
        numStr = numStr.replace(/,/g, '');
      }
    } else if (numStr.includes(',')) {
      numStr = numStr.replace(',', '.');
    }
    const n = parseFloat(numStr);
    return Number.isFinite(n) ? n : 0;
  }

  function formatBRL(val) {
    const n = Number(val || 0);
    const neg = n < 0 ? '-' : '';
    const abs = Math.abs(n).toFixed(2);
    const [intPart, decPart] = abs.split('.');
    const intFormatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${neg}R$ ${intFormatted},${decPart}`;
  }

  function formatQtyBR(val) {
    const n = Number(val || 0);
    if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n));
    return n.toFixed(2).replace('.', ',');
  }

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function classifyCategory(desc, explicitCat) {
    const exp = normalizeText(explicitCat);
    if (exp) {
      if (exp.includes('central') && exp.includes('serv')) return 'central_servicos';
      if (exp.includes('central') || exp.includes('mdf') || exp.includes('chapa')) return 'central_materiais';
      if (exp.includes('ferrag')) return 'ferragens';
      if (exp.includes('ilum') || exp.includes('led')) return 'iluminacao';
      if (exp.includes('eletr')) return 'eletrica';
      if (exp.includes('insum') || exp.includes('cola')) return 'insumos';
      if (exp.includes('vidro') || exp.includes('alumin')) return 'vidro_aluminio';
      if (exp.includes('serv') || exp.includes('montag') || exp.includes('usinag')) return 'servicos';
    }
    const d = normalizeText(desc);
    if (/(led|perfil.*led|fonte slim|dimmer|luminaria|spot)/.test(d)) return 'iluminacao';
    if (/(fio|cabo|tomada|espelho|interruptor|caixinha|eletric|disjuntor)/.test(d)) return 'eletrica';
    if (/(vidro|aluminio|reflecta|argentato|perfil.*porta)/.test(d)) return 'vidro_aluminio';
    if (/(corte|usinagem|fitagem|central)/.test(d) && !/(mdf|chapa)/.test(d)) return 'central_servicos';
    if (/(corredica|dobradica|minifix|cavilha|parafuso|cantoneira|suporte|cabideiro|puxador|pistao|amortecedor|pino|fechadura|trilho)/.test(d)) return 'ferragens';
    if (/(mdf|chapa|compensado|duratex|arauco|guararapes|eucatex|berneck)/.test(d)) return 'central_materiais';
    if (/(cola|adesivo|fita.*borda|silicone|thinner|lixa|estopa)/.test(d)) return 'insumos';
    if (/(montagem|soldagem|recorte|instalacao|frete|servico)/.test(d)) return 'servicos';
    return 'outros';
  }

  /* ==========================================================================
   * 2. PARSERS DE PLANILHAS E TABELAS (CSV / TSV / COLAR / XLSX)
   * ========================================================================== */
  function detectDelimiter(text) {
    const lines = String(text || '').split(/\r?\n/).filter(l => l.trim()).slice(0, 10);
    const counts = { '\t': 0, ';': 0, ',': 0 };
    for (const line of lines) {
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && counts[ch] !== undefined) counts[ch]++;
      }
    }
    if (counts['\t'] >= counts[';'] && counts['\t'] >= counts[','] && counts['\t'] > 0) return '\t';
    if (counts[';'] >= counts[','] && counts[';'] > 0) return ';';
    return ',';
  }

  function parseDelimitedText(text, forcedDelimiter) {
    const raw = String(text || '').replace(/^\uFEFF/, '');
    if (!raw.trim()) return [];
    const delim = forcedDelimiter || detectDelimiter(raw);
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      const next = raw[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(cell.trim());
          cell = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(cell.trim());
          if (row.some(c => c !== '')) rows.push(row);
          row = [];
          cell = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(cell.trim());
          if (row.some(c => c !== '')) rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cell.trim());
    if (row.some(c => c !== '')) rows.push(row);
    return rows;
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  }

  function colLettersToIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  async function parseXLSX(arrayBuffer, JSZipLib) {
    const JSZipImpl = JSZipLib || root.JSZip;
    if (!JSZipImpl) throw new Error('JSZip não disponível para ler arquivo .xlsx');
    const zip = await JSZipImpl.loadAsync(arrayBuffer);

    // 1. Shared Strings
    const sharedStrings = [];
    const ssFile = zip.file('xl/sharedStrings.xml');
    if (ssFile) {
      const ssXml = await ssFile.async('string');
      const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
      for (const si of siMatches) {
        const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
        const txt = tMatches.map(t => decodeXmlEntities(t.replace(/<t\b[^>]*>|<\/t>/g, ''))).join('');
        sharedStrings.push(txt);
      }
    }

    // 2. Workbook sheets & rels
    const sheetEntries = [];
    const wbFile = zip.file('xl/workbook.xml');
    const relsFile = zip.file('xl/_rels/workbook.xml.rels');
    if (wbFile && relsFile) {
      const wbXml = await wbFile.async('string');
      const relsXml = await relsFile.async('string');
      const relMap = {};
      const relTags = relsXml.match(/<Relationship\b[^>]*>/g) || [];
      for (const tag of relTags) {
        const idM = tag.match(/Id="([^"]+)"/);
        const tgtM = tag.match(/Target="([^"]+)"/);
        if (idM && tgtM) {
          let target = tgtM[1].replace(/^\//, '');
          if (!target.startsWith('xl/')) target = 'xl/' + target;
          relMap[idM[1]] = target;
        }
      }
      const sheetTags = wbXml.match(/<sheet\b[^>]*>/g) || [];
      for (const tag of sheetTags) {
        const nameM = tag.match(/name="([^"]+)"/);
        const ridM = tag.match(/r:id="([^"]+)"/);
        if (nameM && ridM && relMap[ridM[1]]) {
          sheetEntries.push({ name: decodeXmlEntities(nameM[1]), path: relMap[ridM[1]] });
        }
      }
    }

    if (!sheetEntries.length) {
      const wsPaths = Object.keys(zip.files).filter(p => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p)).sort();
      wsPaths.forEach((p, idx) => sheetEntries.push({ name: `Planilha ${idx + 1}`, path: p }));
    }

    const sheets = [];
    for (const entry of sheetEntries) {
      const f = zip.file(entry.path);
      if (!f) continue;
      const xml = await f.async('string');
      const rows = [];
      const rowMatches = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
      for (const rXml of rowMatches) {
        const rowArr = [];
        const cellMatches = rXml.match(/<c\b[^>]*>[\s\S]*?<\/c>|<c\b[^>]*\/>/g) || [];
        for (const cXml of cellMatches) {
          const refM = cXml.match(/\br="([A-Z]+)\d+"/i);
          const typeM = cXml.match(/\bt="([^"]+)"/);
          const colIdx = refM ? colLettersToIndex(refM[1].toUpperCase()) : rowArr.length;
          let val = '';
          const cType = typeM ? typeM[1] : '';
          if (cType === 'inlineStr') {
            const tM = cXml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
            val = tM ? decodeXmlEntities(tM[1]) : '';
          } else {
            const vM = cXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
            if (vM) {
              const rawV = decodeXmlEntities(vM[1]);
              if (cType === 's') {
                val = sharedStrings[parseInt(rawV, 10)] ?? '';
              } else {
                val = rawV;
              }
            }
          }
          while (rowArr.length <= colIdx) rowArr.push('');
          rowArr[colIdx] = String(val).trim();
        }
        if (rowArr.some(c => c !== '')) rows.push(rowArr);
      }
      sheets.push({ name: entry.name, rows });
    }
    return { sheets };
  }

  function mapTableRowsToItems(rows) {
    if (!rows || !rows.length) return [];

    // Localiza a linha de cabeçalho
    let headerIdx = -1;
    let colMap = {};
    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const normRow = rows[r].map(normalizeText);
      const hasDesc = normRow.some(c => /(descri|produto|item|material)/.test(c));
      const hasPriceOrQty = normRow.some(c => /(preco|valor|total|qtde|qtd|quant|unit)/.test(c));
      if (hasDesc && hasPriceOrQty) {
        headerIdx = r;
        normRow.forEach((h, idx) => {
          if (colMap.item === undefined && /^(item|#|nº|no)$/.test(h)) colMap.item = idx;
          else if (colMap.categoria === undefined && /(categoria|grupo|tipo)/.test(h)) colMap.categoria = idx;
          else if (colMap.descricao === undefined && /(descri|produto|material|nome)/.test(h)) colMap.descricao = idx;
          else if (colMap.qtdProjeto === undefined && /(qtde\.?\s*projeto|qtd\.?\s*necess|quant\.?\s*necess)/.test(h)) colMap.qtdProjeto = idx;
          else if (colMap.qtdComprar === undefined && /(qtde\.?\s*a\s*comprar|embalagem|qtd|qtde|quant)/.test(h)) colMap.qtdComprar = idx;
          else if (colMap.unidade === undefined && /^(un|unid|unidade)$/.test(h)) colMap.unidade = idx;
          else if (colMap.precoUnit === undefined && /(preco\s*unit|valor\s*unit|unit)/.test(h)) colMap.precoUnit = idx;
          else if (colMap.precoTotal === undefined && /(preco\s*total|total\s*estim|subtotal|^total$)/.test(h)) colMap.precoTotal = idx;
          else if (colMap.marca === undefined && /marca/.test(h)) colMap.marca = idx;
          else if (colMap.fornecedor === undefined && /(fornecedor|empresa|loja)/.test(h)) colMap.fornecedor = idx;
          else if (colMap.link === undefined && /(link|url|acessar)/.test(h)) colMap.link = idx;
        });
        break;
      }
    }

    const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
    const items = [];

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.some(c => String(c || '').trim() !== '')) continue;

      let desc = '';
      let catRaw = '';
      let qtdProj = '';
      let qtdNum = 1;
      let unidade = 'un';
      let precoUnit = 0;
      let precoTotal = 0;
      let marca = '';
      let fornecedor = '';

      if (headerIdx >= 0) {
        desc = colMap.descricao !== undefined ? String(row[colMap.descricao] || '').trim() : '';
        if (!desc && row[1]) desc = String(row[1]).trim();
        catRaw = colMap.categoria !== undefined ? String(row[colMap.categoria] || '').trim() : '';
        qtdProj = colMap.qtdProjeto !== undefined ? String(row[colMap.qtdProjeto] || '').trim() : '';
        const qCompRaw = colMap.qtdComprar !== undefined ? String(row[colMap.qtdComprar] || '').trim() : '';
        qtdNum = parseBRNumber(qCompRaw || qtdProj) || 1;
        unidade = colMap.unidade !== undefined ? String(row[colMap.unidade] || 'un').trim() : 'un';
        precoUnit = colMap.precoUnit !== undefined ? parseBRNumber(row[colMap.precoUnit]) : 0;
        precoTotal = colMap.precoTotal !== undefined ? parseBRNumber(row[colMap.precoTotal]) : 0;
        marca = colMap.marca !== undefined ? String(row[colMap.marca] || '').trim() : '';
        fornecedor = colMap.fornecedor !== undefined ? String(row[colMap.fornecedor] || '').trim() : '';
      } else {
        // Fallback posicional: [Descrição, Qtd, Preço Unit, Total, Fornecedor]
        desc = String(row[0] || '').trim();
        qtdNum = parseBRNumber(row[1]) || 1;
        precoUnit = parseBRNumber(row[2]);
        precoTotal = parseBRNumber(row[3]);
        fornecedor = String(row[4] || '').trim();
      }

      const normDesc = normalizeText(desc);
      if (!desc || /^(total|subtotal|soma|—|-)$/.test(normDesc) || normDesc.startsWith('subtotal geral')) continue;

      if (precoUnit === 0 && precoTotal > 0 && qtdNum > 0) {
        precoUnit = Number((precoTotal / qtdNum).toFixed(2));
      }

      items.push({
        id: `item_${Date.now()}_${r}_${Math.random().toString(36).slice(2, 6)}`,
        categoria: classifyCategory(desc, catRaw),
        descricao: desc,
        qtdProjeto: qtdProj || formatQtyBR(qtdNum),
        qtd: qtdNum,
        unidade: unidade || 'un',
        precoUnit,
        marca,
        fornecedor
      });
    }

    return items;
  }

  /* ==========================================================================
   * 3. EXTRAÇÃO AUTOMÁTICA A PARTIR DOS MÓDULOS .OBJ
   * ========================================================================== */
  function extractItemsFromOBJModules(modulesWithBom, TDG) {
    const items = [];
    const sheetAreaM2 = 2.75 * 1.85; // 5.0875 m² (Chapa padrão 2750x1850)
    const yieldFactor = 0.82;
    const matMap = {};
    const hwTotals = {};

    for (const entry of modulesWithBom) {
      const mod = entry.mod;
      const bom = entry.bom || [];
      for (const row of bom) {
        const key = `${row.mat} (${row.esp.toFixed(0)}mm)`;
        if (!matMap[key]) matMap[key] = { mat: key, areaM2: 0, edgeM: 0, pecas: 0 };
        const areaPiece = (row.comp * row.larg) / 1e6;
        matMap[key].areaM2 += areaPiece * row.qtd;
        matMap[key].edgeM += ((2 * (row.comp + row.larg)) / 1000) * row.qtd * 0.65;
        matMap[key].pecas += row.qtd;
      }
      if (TDG && typeof TDG.extractHardwareItems === 'function') {
        const hw = TDG.extractHardwareItems(mod.parts || mod);
        for (const h of hw) {
          if (h && h.name && h.qtd > 0) {
            hwTotals[h.name] = (hwTotals[h.name] || 0) + h.qtd;
          }
        }
      } else if (TDG && typeof TDG.summarizeHardware === 'function') {
        const hw = TDG.summarizeHardware(mod.parts || mod);
        for (const h of hw) {
          if (h && typeof h === 'object' && h.name) {
            hwTotals[h.name] = (hwTotals[h.name] || 0) + h.qtd;
          }
        }
      }
    }

    for (const m of Object.values(matMap)) {
      const chapas = Math.max(1, Math.ceil(m.areaM2 / (sheetAreaM2 * yieldFactor)));
      items.push({
        id: `obj_mdf_${Math.random().toString(36).slice(2, 7)}`,
        categoria: 'central_materiais',
        descricao: `Chapa MDF ${m.mat} (Área líq. ${m.areaM2.toFixed(2)} m², ${m.pecas} pçs)`,
        qtdProjeto: `${m.areaM2.toFixed(2).replace('.', ',')} m²`,
        qtd: chapas,
        unidade: 'chapa',
        precoUnit: 0,
        marca: '',
        fornecedor: 'Central / Cortecloud'
      });
    }

    for (const [hwName, qty] of Object.entries(hwTotals)) {
      items.push({
        id: `obj_hw_${Math.random().toString(36).slice(2, 7)}`,
        categoria: 'ferragens',
        descricao: hwName,
        qtdProjeto: `${qty} un`,
        qtd: qty,
        unidade: 'un',
        precoUnit: 0,
        marca: '',
        fornecedor: ''
      });
    }

    return items;
  }

  /* ==========================================================================
   * 4. CÁLCULO FINANCEIRO DO ORÇAMENTO
   * ========================================================================== */
  function calculateBudget(state) {
    const items = state.items || [];
    const categoryTotals = {};
    for (const c of CATEGORIES) categoryTotals[c.id] = 0;

    let subtotalItens = 0;
    for (const it of items) {
      const cat = CATEGORY_MAP[it.categoria] ? it.categoria : 'outros';
      const lineTotal = (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0);
      categoryTotals[cat] += lineTotal;
      subtotalItens += lineTotal;
    }

    const centralMateriaisExtra = Number(state.centralMateriaisExtra) || 0;
    const centralServicosExtra = Number(state.centralServicosExtra) || 0;
    categoryTotals.central_materiais += centralMateriaisExtra;
    categoryTotals.central_servicos += centralServicosExtra;

    const subtotalProdutosFabricacao = subtotalItens + centralMateriaisExtra + centralServicosExtra;
    const frete = Number(state.frete) || 0;
    const maoDeObra = Number(state.maoDeObra) || 0;
    const custoTotal = subtotalProdutosFabricacao + frete + maoDeObra;

    const markupPct = Number(state.markupPct) || 0;
    const impostosPct = Number(state.impostosPct) || 0;
    const descontoValor = Number(state.descontoValor) || 0;

    const valorMarkup = custoTotal * (markupPct / 100);
    const baseComMarkup = custoTotal + valorMarkup;
    const valorImpostos = baseComMarkup * (impostosPct / 100);
    const totalFinal = Math.max(0, baseComMarkup + valorImpostos - descontoValor);

    return {
      categoryTotals,
      subtotalItens,
      subtotalProdutosFabricacao,
      frete,
      maoDeObra,
      custoTotal,
      valorMarkup,
      valorImpostos,
      descontoValor,
      totalFinal
    };
  }

  /* ==========================================================================
   * 5. EXPORTAÇÃO CSV E XLSX NATIVO (COM FÓRMULAS)
   * ========================================================================== */
  function csvCell(val) {
    const s = String(val ?? '');
    if (/[;"\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function exportCSV(state) {
    const calc = calculateBudget(state);
    const lines = [];
    lines.push(['Item', 'Categoria', 'Descrição', 'Qtde. Projeto', 'Qtde. Comprar', 'Unidade', 'Preço Unit. (R$)', 'Total (R$)', 'Marca', 'Fornecedor'].map(csvCell).join(';'));

    (state.items || []).forEach((it, idx) => {
      const catLabel = (CATEGORY_MAP[it.categoria] || CATEGORY_MAP.outros).label;
      const tot = (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0);
      lines.push([
        idx + 1,
        catLabel,
        it.descricao,
        it.qtdProjeto || '',
        formatQtyBR(it.qtd),
        it.unidade || 'un',
        Number(it.precoUnit || 0).toFixed(2).replace('.', ','),
        tot.toFixed(2).replace('.', ','),
        it.marca || '',
        it.fornecedor || ''
      ].map(csvCell).join(';'));
    });

    lines.push('');
    lines.push(['', '', 'Subtotal Itens', '', '', '', '', calc.subtotalItens.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (Number(state.centralMateriaisExtra) > 0) lines.push(['', '', 'Central - Chapas MDF e Fitas', '', '', '', '', Number(state.centralMateriaisExtra).toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (Number(state.centralServicosExtra) > 0) lines.push(['', '', 'Central - Corte, Usinagem e Fitagem', '', '', '', '', Number(state.centralServicosExtra).toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (calc.frete > 0) lines.push(['', '', 'Frete / Transporte', '', '', '', '', calc.frete.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (calc.maoDeObra > 0) lines.push(['', '', 'Mão de Obra / Montagem', '', '', '', '', calc.maoDeObra.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (calc.valorMarkup > 0) lines.push(['', '', `Markup (${state.markupPct}%)`, '', '', '', '', calc.valorMarkup.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (calc.valorImpostos > 0) lines.push(['', '', `Impostos (${state.impostosPct}%)`, '', '', '', '', calc.valorImpostos.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    if (calc.descontoValor > 0) lines.push(['', '', 'Desconto', '', '', '', '', (-calc.descontoValor).toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    lines.push(['', '', 'TOTAL GERAL', '', '', '', '', calc.totalFinal.toFixed(2).replace('.', ',')].map(csvCell).join(';'));

    return '\uFEFF' + lines.join('\r\n');
  }

  function xmlEsc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function colIdxToLetter(idx) {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildWorksheetXml(rows) {
    let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    xml += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    rows.forEach((row, rIdx) => {
      const rNum = rIdx + 1;
      xml += `<row r="${rNum}">`;
      row.forEach((cell, cIdx) => {
        const ref = `${colIdxToLetter(cIdx)}${rNum}`;
        if (cell && typeof cell === 'object' && cell.formula) {
          xml += `<c r="${ref}"><f>${xmlEsc(cell.formula)}</f><v>${Number(cell.value || 0)}</v></c>`;
        } else if (typeof cell === 'number' && Number.isFinite(cell)) {
          xml += `<c r="${ref}"><v>${cell}</v></c>`;
        } else {
          xml += `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(cell ?? '')}</t></is></c>`;
        }
      });
      xml += '</row>';
    });
    xml += '</sheetData></worksheet>';
    return xml;
  }

  async function exportXLSX(state, JSZipLib) {
    const JSZipImpl = JSZipLib || root.JSZip;
    if (!JSZipImpl) throw new Error('JSZip não disponível para gerar .xlsx');
    const calc = calculateBudget(state);
    const items = state.items || [];

    // Aba 1: Planilha de Materiais
    const rows1 = [
      ['Item', 'Categoria', 'Descrição do Produto / Serviço', 'Qtde. Projeto', 'Qtde. Comprar', 'Unidade', 'Preço Unit. (R$)', 'Total (R$)', 'Marca', 'Fornecedor']
    ];
    items.forEach((it, idx) => {
      const rNum = idx + 2;
      const q = Number(it.qtd) || 0;
      const pu = Number(it.precoUnit) || 0;
      rows1.push([
        idx + 1,
        (CATEGORY_MAP[it.categoria] || CATEGORY_MAP.outros).label,
        it.descricao || '',
        it.qtdProjeto || '',
        q,
        it.unidade || 'un',
        pu,
        { formula: `E${rNum}*G${rNum}`, value: Number((q * pu).toFixed(2)) },
        it.marca || '',
        it.fornecedor || ''
      ]);
    });
    const lastDataRow = Math.max(2, items.length + 1);
    rows1.push([]);
    rows1.push(['', '', 'SUBTOTAL ITENS', '', '', '', '', { formula: `SUM(H2:H${lastDataRow})`, value: Number(calc.subtotalItens.toFixed(2)) }, '', '']);

    // Aba 2: Resumo de Custos
    const rows2 = [
      ['RESUMO ORÇAMENTÁRIO — PLANILHA DE MATERIAIS E CUSTOS', ''],
      ['Categoria / Etapa', 'Valor (R$)']
    ];
    CATEGORIES.forEach(c => {
      const v = calc.categoryTotals[c.id] || 0;
      if (v > 0) rows2.push([c.label, Number(v.toFixed(2))]);
    });
    rows2.push(['Subtotal Produtos e Fabricação', Number(calc.subtotalProdutosFabricacao.toFixed(2))]);
    if (calc.frete > 0) rows2.push(['Frete / Transporte', Number(calc.frete.toFixed(2))]);
    if (calc.maoDeObra > 0) rows2.push(['Mão de Obra / Montagem', Number(calc.maoDeObra.toFixed(2))]);
    rows2.push(['Custo Total', Number(calc.custoTotal.toFixed(2))]);
    if (calc.valorMarkup > 0) rows2.push([`Markup (${state.markupPct}%)`, Number(calc.valorMarkup.toFixed(2))]);
    if (calc.valorImpostos > 0) rows2.push([`Impostos (${state.impostosPct}%)`, Number(calc.valorImpostos.toFixed(2))]);
    if (calc.descontoValor > 0) rows2.push(['Desconto', Number((-calc.descontoValor).toFixed(2))]);
    rows2.push(['TOTAL GERAL DO ORÇAMENTO', Number(calc.totalFinal.toFixed(2))]);

    const zip = new JSZipImpl();
    zip.file('[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>'
    );
    zip.file('_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'
    );
    zip.file('xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
      '<sheet name="Planilha de Materiais" sheetId="1" r:id="rId1"/>' +
      '<sheet name="Resumo de Custos" sheetId="2" r:id="rId2"/>' +
      '</sheets></workbook>'
    );
    zip.file('xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '</Relationships>'
    );
    zip.file('xl/worksheets/sheet1.xml', buildWorksheetXml(rows1));
    zip.file('xl/worksheets/sheet2.xml', buildWorksheetXml(rows2));

    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  /* ==========================================================================
   * 6. GERADOR DE PDF VETORIAL A4 (PLANILHA DE MATERIAIS E CUSTOS)
   * ========================================================================== */
  function toWinAnsiBytes(str) {
    const out = [];
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code === 0x20AC) out.push(0x80);
      else if (code === 0x2013) out.push(0x96);
      else if (code === 0x2014) out.push(0x97);
      else if (code === 0x2022) out.push(0x95);
      else if (code >= 32 && code <= 255) out.push(code);
      else out.push(63);
    }
    return out;
  }

  function pdfStrLiteral(str) {
    const bytes = toWinAnsiBytes(str);
    let res = '(';
    for (const b of bytes) {
      if (b === 40 || b === 41 || b === 92) res += '\\' + String.fromCharCode(b);
      else if (b < 32 || b > 126) res += '\\' + b.toString(8).padStart(3, '0');
      else res += String.fromCharCode(b);
    }
    return res + ')';
  }

  function hexRgb(hex) {
    const h = String(hex || '#1E3A5F').replace('#', '');
    return [
      (parseInt(h.slice(0, 2), 16) / 255).toFixed(3),
      (parseInt(h.slice(2, 4), 16) / 255).toFixed(3),
      (parseInt(h.slice(4, 6), 16) / 255).toFixed(3)
    ];
  }

  function approxTextWidthA4(str, size, bold) {
    const s = String(str ?? '');
    let w = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ('ilI.,;:\'!| '.includes(ch)) w += 0.28;
      else if ('fjr t()[]'.includes(ch)) w += 0.34;
      else if ('mwMW@'.includes(ch)) w += 0.84;
      else if (ch >= 'A' && ch <= 'Z') w += 0.68;
      else if (ch >= '0' && ch <= '9') w += 0.56;
      else w += 0.53;
    }
    return w * size * (bold ? 1.05 : 1.0);
  }

  function createA4Page() {
    const ops = [];
    return {
      ops,
      rect(x, y, w, h, fillHex, strokeHex, lw = 0.5) {
        if (fillHex) {
          const [r, g, b] = hexRgb(fillHex);
          ops.push(`${r} ${g} ${b} rg`);
        }
        if (strokeHex) {
          const [r, g, b] = hexRgb(strokeHex);
          ops.push(`${r} ${g} ${b} RG ${lw.toFixed(2)} w`);
        }
        ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
        if (fillHex && strokeHex) ops.push('B');
        else if (fillHex) ops.push('f');
        else if (strokeHex) ops.push('S');
      },
      line(x1, y1, x2, y2, strokeHex = '#CBD5E0', lw = 0.5) {
        const [r, g, b] = hexRgb(strokeHex);
        ops.push(`${r} ${g} ${b} RG ${lw.toFixed(2)} w`);
        ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
      },
      text(x, y, str, size = 8, bold = false, colorHex = '#1A202C', align = 'left') {
        const s = String(str ?? '');
        if (!s) return;
        const [r, g, b] = hexRgb(colorHex);
        const font = bold ? '/F2' : '/F1';
        const estW = approxTextWidthA4(s, size, bold);
        let tx = x;
        if (align === 'center') tx = x - estW * 0.5;
        else if (align === 'right') tx = x - estW;
        ops.push(`BT ${font} ${size.toFixed(1)} Tf ${r} ${g} ${b} rg 1 0 0 1 ${tx.toFixed(2)} ${y.toFixed(2)} Tm ${pdfStrLiteral(s)} Tj ET`);
      }
    };
  }

  function assembleA4PDF(pages) {
    const W = 595.28;
    const H = 841.89;
    const objs = [];
    const addObj = (body) => { objs.push(body); return objs.length; };

    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesId = addObj('__PAGES__');
    const pageIds = [];

    for (const pg of pages) {
      const streamStr = pg.ops.join('\n');
      const contentId = addObj(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`);
      const pageId = addObj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`);
      pageIds.push(pageId);
    }

    objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

    const chunks = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'];
    const offsets = [0];
    let pos = chunks[0].length;
    for (let i = 0; i < objs.length; i++) {
      offsets.push(pos);
      const entry = `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
      chunks.push(entry);
      pos += entry.length;
    }
    const xrefPos = pos;
    let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    chunks.push(xref);

    const fullStr = chunks.join('');
    const bytes = new Uint8Array(fullStr.length);
    for (let i = 0; i < fullStr.length; i++) bytes[i] = fullStr.charCodeAt(i) & 0xFF;
    return bytes;
  }

  function truncateStr(str, maxChars) {
    const s = String(str || '').trim();
    if (s.length <= maxChars) return s;
    return s.slice(0, Math.max(1, maxChars - 3)) + '...';
  }

  function generateCostPDF(state, company, serviceInfo = {}) {
    const W = 595.28;
    const M = 32;
    const CW = W - 2 * M;
    const calc = calculateBudget(state);
    const items = state.items || [];
    const c = company || {};
    const dt = serviceInfo.dateStr || new Date().toLocaleDateString('pt-BR');
    const cliente = serviceInfo.clientName || state.clientName || '—';
    const servico = serviceInfo.serviceNumber || state.serviceNumber || '—';

    const pages = [];
    let pg = createA4Page();
    pages.push(pg);

    const drawHeader = (page, isFirst) => {
      page.rect(M, 775, CW, 42, '#1E3A5F', null);
      page.text(M + 12, 799, c.nomeFantasia || 'MOOV PLANEJADOS', 13, true, '#FFFFFF', 'left');
      const sub1 = [c.razaoSocial, c.cnpj ? `CNPJ: ${c.cnpj}` : ''].filter(Boolean).join('  •  ');
      if (sub1) page.text(M + 12, 785, truncateStr(sub1, 68), 7.2, false, '#CBD5E0', 'left');

      page.text(W - M - 12, 799, 'PLANILHA DE MATERIAIS E CUSTOS', 10.2, true, '#FFFFFF', 'right');
      page.text(W - M - 12, 785, `Cliente: ${truncateStr(cliente, 26)}  |  Serv.: ${servico}  |  ${dt}`, 7.2, false, '#E2E8F0', 'right');

      if (!isFirst) return 758;
      // Bloco de contatos (sem corte do e-mail)
      const contatoParts = [c.site, c.instagram, c.whatsapp ? `WhatsApp: ${c.whatsapp}` : '', c.email].filter(Boolean);
      const contatos = contatoParts.join('  •  ');
      if (contatos) {
        const maxBarW = CW - 16;
        let fsContato = 7.0;
        const wAt7 = approxTextWidthA4(contatos, fsContato, false);
        if (wAt7 <= maxBarW) {
          page.rect(M, 756, CW, 16, '#EDF2F7', '#CBD5E0', 0.4);
          page.text(M + 8, 761.5, contatos, fsContato, false, '#4A5568', 'left');
          return 742;
        }
        const scaledFs = fsContato * (maxBarW / wAt7);
        if (scaledFs >= 5.8) {
          page.rect(M, 756, CW, 16, '#EDF2F7', '#CBD5E0', 0.4);
          page.text(M + 8, 761.5, contatos, scaledFs, false, '#4A5568', 'left');
          return 742;
        }
        // Quebra em 2 linhas se houver muitos dados de contato
        const mid = Math.ceil(contatoParts.length / 2);
        const line1 = contatoParts.slice(0, mid).join('  •  ');
        const line2 = contatoParts.slice(mid).join('  •  ');
        page.rect(M, 746, CW, 26, '#EDF2F7', '#CBD5E0', 0.4);
        page.text(M + 8, 762, line1, 6.8, false, '#4A5568', 'left');
        page.text(M + 8, 751, line2, 6.8, false, '#4A5568', 'left');
        return 732;
      }
      return 758;
    };

    let y = drawHeader(pg, true);

    // Bloco Resumo Orçamentário (Página 1)
    pg.rect(M, y - 16, CW, 16, '#2B6CB0', null);
    pg.text(M + 8, y - 11, 'RESUMO ORÇAMENTÁRIO POR CATEGORIA', 8.2, true, '#FFFFFF', 'left');
    y -= 16;

    const summaryRows = [];
    CATEGORIES.forEach(cat => {
      const val = calc.categoryTotals[cat.id] || 0;
      if (val > 0) summaryRows.push([cat.label, formatBRL(val), false]);
    });
    summaryRows.push(['Subtotal Produtos e Fabricação', formatBRL(calc.subtotalProdutosFabricacao), true]);
    if (calc.frete > 0) summaryRows.push(['Frete / Transporte', formatBRL(calc.frete), false]);
    if (calc.maoDeObra > 0) summaryRows.push(['Mão de Obra / Montagem', formatBRL(calc.maoDeObra), false]);
    if (calc.valorMarkup > 0) summaryRows.push([`Markup (${state.markupPct}%)`, formatBRL(calc.valorMarkup), false]);
    if (calc.valorImpostos > 0) summaryRows.push([`Impostos (${state.impostosPct}%)`, formatBRL(calc.valorImpostos), false]);
    if (calc.descontoValor > 0) summaryRows.push(['Desconto', `- ${formatBRL(calc.descontoValor)}`, false]);

    const rowH = 14.5;
    summaryRows.forEach((sr, idx) => {
      y -= rowH;
      const bg = sr[2] ? '#EDF2F7' : (idx % 2 === 0 ? '#FFFFFF' : '#F7F9FC');
      pg.rect(M, y, CW, rowH, bg, '#CBD5E0', 0.35);
      pg.text(M + 8, y + 4.5, sr[0], 7.6, sr[2], '#1A202C', 'left');
      pg.text(W - M - 8, y + 4.5, sr[1], 7.8, sr[2], '#1A202C', 'right');
    });

    // Total Geral destacado
    y -= 20;
    pg.rect(M, y, CW, 20, '#1E3A5F', null);
    pg.text(M + 10, y + 6.5, 'TOTAL GERAL DO ORÇAMENTO', 9.2, true, '#FFFFFF', 'left');
    pg.text(W - M - 10, y + 6.5, formatBRL(calc.totalFinal), 10.5, true, '#FFFFFF', 'right');
    y -= 18;

    // Tabela Detalhada de Itens
    const cols = [
      { label: '#', w: 22, align: 'center' },
      { label: 'Categoria', w: 72, align: 'left' },
      { label: 'Descrição do Produto / Serviço', w: 205, align: 'left' },
      { label: 'Qtd', w: 42, align: 'right' },
      { label: 'Unitário', w: 58, align: 'right' },
      { label: 'Total', w: 62, align: 'right' },
      { label: 'Fornecedor', w: CW - 461, align: 'left' }
    ];

    const drawTableHeader = (page, topY) => {
      page.rect(M, topY - 16, CW, 16, '#4A5568', null);
      let cx = M;
      for (const col of cols) {
        const tx = col.align === 'center' ? cx + col.w / 2 : (col.align === 'right' ? cx + col.w - 4 : cx + 4);
        page.text(tx, topY - 11, col.label, 7.2, true, '#FFFFFF', col.align);
        cx += col.w;
      }
      return topY - 16;
    };

    y = drawTableHeader(pg, y);

    items.forEach((it, idx) => {
      if (y < 52) {
        pg = createA4Page();
        pages.push(pg);
        y = drawHeader(pg, false);
        y = drawTableHeader(pg, y);
      }
      const rH = 14;
      y -= rH;
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F7F9FC';
      pg.rect(M, y, CW, rH, bg, '#CBD5E0', 0.3);

      const catShort = (CATEGORY_MAP[it.categoria] || CATEGORY_MAP.outros).short;
      const tot = (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0);
      const vals = [
        String(idx + 1),
        truncateStr(catShort, 15),
        truncateStr(it.descricao, 46),
        `${formatQtyBR(it.qtd)} ${truncateStr(it.unidade || 'un', 4)}`,
        formatBRL(it.precoUnit),
        formatBRL(tot),
        truncateStr(it.fornecedor || it.marca || '—', 14)
      ];

      let cx = M;
      vals.forEach((val, j) => {
        const col = cols[j];
        const tx = col.align === 'center' ? cx + col.w / 2 : (col.align === 'right' ? cx + col.w - 4 : cx + 4);
        pg.text(tx, y + 4.3, val, 6.9, j === 5, '#1A202C', col.align);
        cx += col.w;
      });
    });

    // Observações livres e validade padrão ao final do orçamento
    const obsText = String(state.observacoes || '').trim();
    if (obsText) {
      if (y < 72) {
        pg = createA4Page();
        pages.push(pg);
        y = drawHeader(pg, false);
      }
      y -= 16;
      pg.text(M, y, 'Observações:', 8.2, true, '#1E3A5F', 'left');
      y -= 12;
      const obsLines = [];
      for (const rawLine of obsText.split(/\r?\n/)) {
        const words = rawLine.split(/\s+/);
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (test.length > 95) {
            if (cur) obsLines.push(cur);
            cur = w;
          } else {
            cur = test;
          }
        }
        obsLines.push(cur);
      }
      for (const line of obsLines) {
        if (y < 52) {
          pg = createA4Page();
          pages.push(pg);
          y = drawHeader(pg, false);
        }
        pg.text(M, y, line, 7.6, false, '#2D3748', 'left');
        y -= 11;
      }
    }

    if (y < 52) {
      pg = createA4Page();
      pages.push(pg);
      y = drawHeader(pg, false);
    }
    y -= 14;
    pg.text(M, y, 'Validade do orçamento: 15 dias.', 8.2, true, '#1E3A5F', 'left');

    // Rodapé em todas as páginas
    const totalPgs = pages.length;
    pages.forEach((p, idx) => {
      p.line(M, 34, W - M, 34, '#CBD5E0', 0.5);
      p.text(M, 23, `${c.nomeFantasia || 'Moov Planejados'}  •  Gerado em ${dt}`, 6.8, false, '#4A5568', 'left');
      p.text(W - M, 23, `Página ${idx + 1} de ${totalPgs}`, 6.8, true, '#1E3A5F', 'right');
    });

    return assembleA4PDF(pages);
  }

  const SpreadsheetEngine = {
    CATEGORIES,
    CATEGORY_MAP,
    parseBRNumber,
    formatBRL,
    formatQtyBR,
    classifyCategory,
    parseDelimitedText,
    parseXLSX,
    mapTableRowsToItems,
    extractItemsFromOBJModules,
    calculateBudget,
    exportCSV,
    exportXLSX,
    generateCostPDF
  };

  if (typeof root !== 'undefined') root.SpreadsheetEngine = SpreadsheetEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = { SpreadsheetEngine };
})(typeof window !== 'undefined' ? window : globalThis);
