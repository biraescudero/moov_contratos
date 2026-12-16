/**
 * Cortecloud 3D Studio & Project Exporter
 * TechnicalDrawingGenerator — Geração nativa (100% JS, offline) de desenhos técnicos
 * detalhados em DXF (CAD 1:1 mm) e PDF vetorial (Pranchas A3 Paisagem, 2 páginas/módulo).
 *
 * Compatível com Chrome Extension Manifest V3 (sem eval, sem innerHTML) e Node.js.
 */
(function (root) {
  'use strict';

  const COLOR_NAVY = '#1E3A5F';
  const COLOR_SLATE = '#4A5568';
  const COLOR_LIGHT_BG = '#F7F9FC';
  const COLOR_DIM = '#C53030';
  const COLOR_HINGE = '#2B6CB0';
  const COLOR_TEXT = '#1A202C';
  const COLOR_BORDER = '#CBD5E0';
  const COLOR_FOOTER_BG = '#EDF2F7';

  /* ==========================================================================
   * 1. UTILITÁRIOS DE FORMATAÇÃO E DADOS DA MARCENARIA
   * ========================================================================== */
  function formatDateBR(date) {
    const d = date instanceof Date ? date : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function sanitizeFilename(str, fallback = 'Projeto') {
    const s = String(str || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return s || fallback;
  }

  function formatCompanyAddress(c) {
    if (!c) return '';
    const p1 = [c.logradouro, c.numero ? `nº ${c.numero}` : '', c.complemento].filter(Boolean).join(', ');
    const p2 = [c.bairro, [c.cidade, c.uf].filter(Boolean).join('/')].filter(Boolean).join(' - ');
    const p3 = c.cep ? `CEP ${c.cep}` : '';
    return [p1, p2, p3].filter(Boolean).join(' — ');
  }

  function formatCompanyContacts(c) {
    if (!c) return '';
    const parts = [];
    if (c.site) parts.push(c.site);
    if (c.instagram) parts.push(`Instagram: ${c.instagram}`);
    if (c.whatsapp) parts.push(`WhatsApp: ${c.whatsapp}`);
    if (c.email) parts.push(c.email);
    return parts.join('  •  ');
  }

  function normalizeCompany(company) {
    const c = company || {};
    return {
      nomeFantasia: String(c.nomeFantasia || '').trim(),
      razaoSocial: String(c.razaoSocial || '').trim(),
      cnpj: String(c.cnpj || '').trim(),
      logradouro: String(c.logradouro || '').trim(),
      numero: String(c.numero || '').trim(),
      complemento: String(c.complemento || '').trim(),
      bairro: String(c.bairro || '').trim(),
      cidade: String(c.cidade || '').trim(),
      uf: String(c.uf || '').trim().toUpperCase(),
      cep: String(c.cep || '').trim(),
      site: String(c.site || '').trim(),
      instagram: String(c.instagram || '').trim(),
      whatsapp: String(c.whatsapp || '').trim(),
      email: String(c.email || '').trim()
    };
  }

  function hexToRgb01(hex) {
    const h = String(hex || '#E2E8F0').replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    return [isNaN(r) ? 0.88 : r, isNaN(g) ? 0.88 : g, isNaN(b) ? 0.88 : b];
  }

  function shadeHex(hex, factor) {
    const [r, g, b] = hexToRgb01(hex);
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v * factor * 255)));
    const toH = (n) => n.toString(16).padStart(2, '0');
    return `#${toH(clamp(r))}${toH(clamp(g))}${toH(clamp(b))}`;
  }

  function fmtNum(v) {
    const n = Number(v || 0);
    const s = n.toFixed(1);
    return s.endsWith('.0') ? s.slice(0, -2) : s;
  }

  /* ==========================================================================
   * 2. PARSER DE MTL E OBJ (100% FIEL AO CORTECLOUD, AUTO-DETECÇÃO EIXO X)
   * ========================================================================== */
  function parseMTL(mtlText) {
    const mats = {};
    if (!mtlText) return mats;
    let cur = null;
    let lastComment = '';
    const lines = String(mtlText).split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('# ')) {
        lastComment = line.slice(2);
      } else if (line.startsWith('newmtl ')) {
        cur = line.slice(7).trim();
        mats[cur] = { name: cur, hex: '#E2E8F0', label: cur, esp: null };
        const mEsp = cur.match(/_(\d+mm)\b/i);
        const espStr = mEsp ? mEsp[1] : '';
        const mCor = lastComment.match(/cor=([A-ZÀ-Ú0-9_\s-]+?)(?:\s+TURG|\s*\||$)/i);
        const mAcab = lastComment.match(/acabamento=([A-Z0-9_]+)/i);
        const mMarca = lastComment.match(/marca=([^|®\n]+)/i);
        if (mCor && !/^(MDF_Miolo|Usinagem|Ferragem|Fita_)/.test(cur)) {
          const toTitle = (s) => s.trim().toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());
          const cor = toTitle(mCor[1].replace(/_/g, ' '));
          const acab = mAcab ? toTitle(mAcab[1]) : '';
          const marca = mMarca ? toTitle(mMarca[1].trim()) : '';
          const partsLbl = [`MDF ${espStr}`.trim(), cor];
          if (acab) partsLbl.push(acab);
          let lbl = partsLbl.join(' ');
          if (marca) lbl += ` (${marca})`;
          mats[cur].label = lbl;
          if (espStr) mats[cur].esp = parseInt(espStr.replace(/mm/i, ''), 10);
        }
      } else if (line.startsWith('Kd ') && cur && mats[cur]) {
        const p = line.split(/\s+/);
        if (p.length >= 4) {
          const toH = (x) => Math.max(0, Math.min(255, Math.round(parseFloat(x) * 255))).toString(16).padStart(2, '0');
          mats[cur].hex = `#${toH(p[1])}${toH(p[2])}${toH(p[3])}`.toUpperCase();
        }
      }
    }
    return mats;
  }

  function parseRgbMtlString(name) {
    const m = String(name || '').trim().match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
    if (!m) return null;
    const clamp = (n) => Math.max(0, Math.min(255, parseInt(n, 10) || 0));
    const r = clamp(m[1]), g = clamp(m[2]), b = clamp(m[3]);
    const toH = (n) => n.toString(16).padStart(2, '0').toUpperCase();
    return { r, g, b, hex: `#${toH(r)}${toH(g)}${toH(b)}` };
  }

  function isMachiningFuroMtl(m) {
    return m === 'Usinagem_Furo' || m === '38,38,38';
  }

  function isMachiningRasgoMtl(m) {
    return m === 'Usinagem_Rasgo' || m === '51,51,51';
  }

  function isRawCoreMtl(m) {
    return m === 'MDF_Miolo_Cru' || m === '199,166,115';
  }

  function isGenericCadName(name) {
    const s = String(name || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().toLowerCase();
    return /^(solido|solid|body|corpo|mesh|malha|component|componente|objeto|object|peca|part|grupo|group)[\s_-]*\d*(?:_\d+)*$/.test(s);
  }

  const KNOWN_PART_ROOT_RE = /^(tamponamento|lateral|base|tampo|travessa|fundo|divisoria|porta(?!s\b)|frente_gaveta|contra_frente|contra_fundo|gaveta|prateleira|rodape|ripado|painel|sarrafo|engrosso|saia|pe_mesa|pe_engrosso|enchimento|afastador|reforco)\b/i;

  function stripModulePrefixFromBodies(items) {
    const ccBodies = items.filter(it => it.isCortecloud && it.body).map(it => it.body);
    let commonPrefixTokens = [];
    if (ccBodies.length >= 2) {
      const splitFirst = ccBodies[0].split('_');
      let maxLen = splitFirst.length - 1;
      for (let t = 0; t < maxLen; t++) {
        const rest = splitFirst.slice(t).join('_');
        if (KNOWN_PART_ROOT_RE.test(rest)) {
          maxLen = t;
          break;
        }
      }
      for (let i = 1; i < ccBodies.length; i++) {
        const toks = ccBodies[i].split('_');
        maxLen = Math.min(maxLen, toks.length - 1);
        let j = 0;
        while (j < maxLen && toks[j].toLowerCase() === splitFirst[j].toLowerCase()) {
          const rest = toks.slice(j).join('_');
          if (KNOWN_PART_ROOT_RE.test(rest)) break;
          j++;
        }
        maxLen = j;
      }
      if (maxLen > 0) commonPrefixTokens = splitFirst.slice(0, maxLen);
    }
    const commonPrefix = commonPrefixTokens.join('_');
    return {
      commonPrefix,
      extractShort(body, modIdClean) {
        let s = String(body || '');
        if (commonPrefix && s.toLowerCase().startsWith(commonPrefix.toLowerCase() + '_')) {
          return s.slice(commonPrefix.length + 1);
        }
        if (modIdClean && s.toLowerCase().startsWith(modIdClean.toLowerCase() + '_')) {
          return s.slice(modIdClean.length + 1);
        }
        const toks = s.split('_');
        for (let i = 0; i < toks.length; i++) {
          const rest = toks.slice(i).join('_');
          if (KNOWN_PART_ROOT_RE.test(rest)) return rest;
        }
        return s;
      }
    };
  }

  function classifyPiece(shortName) {
    const sn = String(shortName || '').toLowerCase();
    if (sn.includes('tamponamento')) return 'tamponamento';
    if (/(?:^|_)porta(?:_|$)/.test(sn)) return 'porta';
    if (sn.includes('frente_gaveta')) return 'gaveta_frente';
    if (sn.includes('gaveta') || sn.includes('contra_frente') || sn.includes('contra_fundo')) return 'gaveta_corpo';
    if (sn.includes('prateleira')) return 'prateleira';
    if (sn.includes('divisoria')) return 'divisoria';
    if (sn.includes('travessa')) return 'travessa';
    if (sn.includes('fundo')) return 'fundo';
    if (sn.includes('rodape')) return 'rodape';
    if (sn.includes('ripado')) return 'ripado';
    if (sn.includes('painel')) return 'painel';
    if (sn.includes('sarrafo')) return 'sarrafo';
    if (sn.includes('engrosso') || sn.includes('saia') || sn.includes('pe_mesa') || sn.includes('enchimento') || sn.includes('afastador')) return 'estrutura';
    return 'caixa';
  }

  function pickPrimaryMtl(mtlsSet, mtlAreas, rawName, espReal, mtlDb) {
    const espInt = Math.max(1, Math.round(Number(espReal) || 18));
    const mHdr = String(rawName || '').match(/^(\d+(?:\.\d+)?)mm_MDF_([A-Za-z0-9_]+?)_TURG[A-Za-z0-9]+_/i)
      || String(rawName || '').match(/^(\d+(?:\.\d+)?)mm_MDF_([A-Za-z0-9]+)_/i);
    const hdrEsp = mHdr ? Math.round(parseFloat(mHdr[1])) : espInt;
    const hdrCorRaw = mHdr ? mHdr[2].replace(/_/g, ' ').trim() : '';
    const hdrCorTitle = hdrCorRaw
      ? hdrCorRaw.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase())
      : '';

    const allMtls = Array.from(mtlsSet || []).filter(Boolean);
    const nonMach = allMtls.filter(m =>
      !isMachiningFuroMtl(m) && !isMachiningRasgoMtl(m) &&
      !m.startsWith('Ferragem_') && !m.startsWith('Fita_')
    );
    let candidates = nonMach.filter(m => !isRawCoreMtl(m));
    if (candidates.length === 0) candidates = nonMach;

    if (mtlAreas && candidates.length > 1) {
      candidates.sort((a, b) => (mtlAreas.get(b) || 0) - (mtlAreas.get(a) || 0));
    }

    if (candidates.length > 0) {
      const m = candidates[0];
      const info = mtlDb[m] || {};
      const rgbParsed = parseRgbMtlString(m);
      const hex = (info.hex && info.hex !== '#E2E8F0') ? info.hex : (rgbParsed ? rgbParsed.hex : (info.hex || '#E5E7EB'));

      if (info.label && info.label !== m && !parseRgbMtlString(info.label)) {
        return { code: m, label: info.label, hex };
      }
      if (hdrCorTitle) {
        return { code: `${hdrCorRaw.toUpperCase().replace(/\s+/g, '_')}_${hdrEsp}mm`, label: `MDF ${hdrEsp}mm ${hdrCorTitle}`, hex };
      }
      if (rgbParsed) {
        return { code: `MDF_${espInt}MM_${m.replace(/\s+/g, '')}`, label: `MDF ${espInt}mm`, hex };
      }
      return { code: m, label: info.label || m, hex };
    }

    if (hdrCorTitle) {
      for (const k of Object.keys(mtlDb)) {
        if (k.toUpperCase().includes(hdrCorRaw.toUpperCase()) && k.includes(`${hdrEsp}mm`) && !k.startsWith('Fita_')) {
          return { code: k, label: mtlDb[k].label, hex: mtlDb[k].hex };
        }
      }
      return { code: `${hdrCorRaw.toUpperCase()}_${hdrEsp}mm`, label: `MDF ${hdrEsp}mm ${hdrCorTitle}`, hex: '#E2E8F0' };
    }
    return { code: `MDF_${espInt}MM`, label: `MDF ${espInt}mm`, hex: '#E2E8F0' };
  }

  function friendlyPieceName(p) {
    if (p.customFriendlyName) return p.customFriendlyName;
    const sn = String(p.shortName || '').replace(/(?:_\d+)+$/, '').toLowerCase();
    const mapping = {
      lateral_tamponamento_direita: 'Tamponamento Lateral Direito',
      lateral_tamponamento_esquerda: 'Tamponamento Lateral Esquerdo',
      tamponamento_superior: 'Tamponamento Superior',
      tamponamento_inferior: 'Tamponamento Inferior',
      lateral_direita: 'Lateral Direita (Caixa)',
      lateral_esquerda: 'Lateral Esquerda (Caixa)',
      lateral_direita_gaveteiro: 'Lateral Direita do Gaveteiro',
      lateral_esquerda_gaveteiro: 'Lateral Esquerda do Gaveteiro',
      lateral_direita_maleiro: 'Lateral Direita do Maleiro',
      lateral_esquerda_maleiro: 'Lateral Esquerda do Maleiro',
      lateral_direita_gaveta: 'Lateral Direita de Gaveta',
      lateral_esquerda_gaveta: 'Lateral Esquerda de Gaveta',
      base_inferior: 'Base Inferior',
      base_maleiro: 'Base do Maleiro',
      tampo: 'Tampo Superior',
      tampo_mesa: 'Tampo da Mesa',
      tampo_engrosso: 'Engrosso do Tampo',
      tampo_maleiro: 'Tampo do Maleiro',
      saia: 'Saia / Travessa Estrutural',
      pe_mesa: 'Pé Lateral da Mesa',
      pe_engrosso: 'Engrosso do Pé',
      fundo: 'Fundo Principal',
      fundo_reforcado: 'Fundo Reforçado',
      fundo_maleiro: 'Fundo do Maleiro',
      fundo_gaveta: 'Fundo de Gaveta',
      contra_frente: 'Contra-frente de Gaveta',
      contra_fundo: 'Contra-fundo (Traseira) de Gaveta',
      frente_gaveta: 'Frente de Gaveta',
      travessa_reforco: 'Travessa de Reforço Traseira',
      travessa_reforco_maleiro: 'Travessa de Reforço do Maleiro',
      travessa_dianteira: 'Travessa Dianteira',
      travessa_dianteira_v: 'Travessa Dianteira Vertical',
      travessa_traseira_v: 'Travessa Traseira Vertical',
      divisoria: 'Divisória Vertical Interna',
      divisoria_estrutural: 'Divisória Estrutural',
      prateleira: 'Prateleira Interna',
      prateleira_inferior: 'Prateleira Inferior',
      prateleira_conjunto_prateleiras: 'Prateleira Interna',
      rodape_dianteiro: 'Rodapé Dianteiro',
      rodape_traseiro: 'Rodapé Traseiro',
      travessa_rodape: 'Travessa Lateral de Rodapé',
      reforco_rodape: 'Reforço Superior de Rodapé',
      painel: 'Painel Base',
      ripado: 'Ripa Vertical',
      sarrafo: 'Sarrafo de Fixação',
      enchimento_direita_frontal: 'Enchimento Frontal Direito',
      enchimento_esquerda_frontal: 'Enchimento Frontal Esquerdo',
      afastador_gaveteiro_direito: 'Afastador Gaveteiro Direito',
      afastador_gaveteiro_esquerdo: 'Afastador Gaveteiro Esquerdo'
    };
    if (p.cat === 'porta') {
      if (p.hingeSide === 'T') return 'Porta Basculante (Dobradiça Superior)';
      if (p.hingeSide === 'B') return 'Porta Basculante (Dobradiça Inferior)';
      return p.hingeSide === 'L' ? 'Porta (Dobradiça à Esquerda)' : 'Porta (Dobradiça à Direita)';
    }
    if (mapping[sn]) return mapping[sn];
    for (const k of Object.keys(mapping)) {
      if (sn.endsWith('_' + k)) return mapping[k];
    }
    return sn.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
  }

  function extractConnectedComponents(faces, verts) {
    if (!faces || faces.length === 0) return [];
    const parent = new Map();
    const find = (k) => {
      let cur = k;
      while (parent.get(cur) !== cur) cur = parent.get(cur);
      let r = k;
      while (r !== cur) {
        const nxt = parent.get(r);
        parent.set(r, cur);
        r = nxt;
      }
      return cur;
    };
    const union = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };
    const vKey = (vi) => {
      const v = verts[vi];
      return `${Math.round(v[0] * 20)},${Math.round(v[1] * 20)},${Math.round(v[2] * 20)}`;
    };

    const faceFirstKey = new Array(faces.length);
    for (let i = 0; i < faces.length; i++) {
      const fvs = faces[i].fvs;
      let k0 = null;
      for (let j = 0; j < fvs.length; j++) {
        const k = vKey(fvs[j]);
        if (!parent.has(k)) parent.set(k, k);
        if (j === 0) k0 = k;
        else union(k0, k);
      }
      faceFirstKey[i] = k0;
    }

    const buckets = new Map();
    for (let i = 0; i < faces.length; i++) {
      const root = find(faceFirstKey[i]);
      if (!buckets.has(root)) buckets.set(root, []);
      buckets.get(root).push(faces[i]);
    }

    const out = [];
    for (const compFaces of buckets.values()) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      const mtls = new Set();
      const mtlAreas = new Map();
      for (const f of compFaces) {
        if (f.mtl) mtls.add(f.mtl);
        const fvs = f.fvs;
        for (const vi of fvs) {
          const v = verts[vi];
          if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0];
          if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1];
          if (v[2] < z0) z0 = v[2]; if (v[2] > z1) z1 = v[2];
        }
        if (f.mtl && fvs.length >= 3) {
          const p0 = verts[fvs[0]];
          let area = 0;
          for (let k = 1; k < fvs.length - 1; k++) {
            const p1 = verts[fvs[k]], p2 = verts[fvs[k + 1]];
            const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
            const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
            const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
            area += 0.5 * Math.hypot(cx, cy, cz);
          }
          mtlAreas.set(f.mtl, (mtlAreas.get(f.mtl) || 0) + area);
        }
      }
      out.push({
        x0, x1, y0, y1, z0, z1,
        dx: x1 - x0, dy: y1 - y0, dz: z1 - z0,
        faceCount: compFaces.length,
        mtls,
        mtlAreas
      });
    }
    return out;
  }

  function clusterCoords(vals, tol = 55) {
    if (!vals || vals.length === 0) return [];
    const sorted = vals.slice().sort((a, b) => a - b);
    const clusters = [];
    for (const v of sorted) {
      if (!clusters.length || v - clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1] > tol) {
        clusters.push([v]);
      } else {
        clusters[clusters.length - 1].push(v);
      }
    }
    return clusters.map(c => +(c.reduce((a, b) => a + b, 0) / c.length).toFixed(1));
  }

  function parseOBJModule(objText, mtlText, meta = {}) {
    const metaObj = typeof meta === 'string' ? { modId: meta, titulo: meta } : (meta || {});
    const mtlDb = parseMTL(mtlText);
    const verts = [];
    const groups = [];
    let curG = null;
    let activeMtl = null;
    let invertX = false;

    const lines = String(objText || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line.startsWith('#')) {
        const low = line.toLowerCase();
        if (low.includes('direita->esquerda')) invertX = true;
        else if (low.includes('esquerda->direita')) invertX = false;
        continue;
      }
      const p = line.split(/\s+/);
      const cmd = p[0];
      if (cmd === 'v' && p.length >= 4) {
        verts.push([parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
      } else if (cmd === 'g' || cmd === 'o') {
        const gName = p.slice(1).join(' ') || `Peca_${groups.length + 1}`;
        if (cmd === 'g' && curG && curG.rawName === gName && curG.faces.length === 0) {
          continue;
        }
        curG = { rawName: gName, faces: [] };
        groups.push(curG);
      } else if (cmd === 'usemtl') {
        activeMtl = p.slice(1).join(' ');
      } else if (cmd === 'f') {
        if (!curG) {
          curG = { rawName: 'Peca_1', faces: [] };
          groups.push(curG);
        }
        const fvs = [];
        for (let k = 1; k < p.length; k++) {
          const rawIdx = parseInt(p[k].split('/')[0], 10);
          const vi = rawIdx < 0 ? verts.length + rawIdx : rawIdx - 1;
          if (vi >= 0 && vi < verts.length) fvs.push(vi);
        }
        if (fvs.length >= 3) {
          curG.faces.push({ fvs, mtl: activeMtl });
        }
      }
    }

    const modIdClean = sanitizeFilename(metaObj.modId || metaObj.titulo || '', '');
    const candidateItems = [];
    const hingeCupsRaw = [];
    const pilotHolesRaw = [];

    for (const g of groups) {
      if (g.faces.length === 0) continue;
      if (/^ferragem_/i.test(g.rawName)) continue;

      const furoFaces = [];
      const bodyFaces = [];
      for (const f of g.faces) {
        if (f.mtl && f.mtl.startsWith('Ferragem_')) continue;
        if (isMachiningRasgoMtl(f.mtl)) continue;
        if (isMachiningFuroMtl(f.mtl)) furoFaces.push(f);
        else bodyFaces.push(f);
      }

      // Processa furos explícitos (canecos Ø35mm e furos piloto de calço de dobradiça)
      if (furoFaces.length > 0) {
        const furoComps = extractConnectedComponents(furoFaces, verts);
        for (const fc of furoComps) {
          const dims = [fc.dx, fc.dy, fc.dz].sort((a, b) => a - b);
          if (dims[0] >= 4 && dims[0] <= 22 && dims[1] >= 26 && dims[1] <= 42 && dims[2] >= 26 && dims[2] <= 42 && Math.abs(dims[2] - dims[1]) <= 6) {
            hingeCupsRaw.push(fc);
          } else if (dims[2] <= 8) {
            pilotHolesRaw.push(fc);
          }
        }
      }

      if (bodyFaces.length === 0) continue;

      // Decompõe cada grupo em sólidos individuais conexos (ex: Sólido1 com 2 laterais separadas)
      const comps = extractConnectedComponents(bodyFaces, verts);
      let compIdx = 0;
      for (const comp of comps) {
        const dims = [comp.dx, comp.dy, comp.dz].sort((a, b) => a - b);
        const [d0, d1, d2] = dims;

        // Caneco Ø35mm sem material explícito (herdado em OBJ)
        if (d0 >= 4 && d0 <= 22 && d1 >= 26 && d1 <= 42 && d2 >= 26 && d2 <= 42 && Math.abs(d2 - d1) <= 6 && comp.faceCount >= 20) {
          hingeCupsRaw.push(comp);
          continue;
        }
        // Furos pequenos, cavilhas, tambores minifix ou parafusos (< 45mm)
        if (d2 < 45) {
          if (d2 <= 8) pilotHolesRaw.push(comp);
          continue;
        }
        // Canais abertos de rasgo de fundo (ex: 6.7 x 8 mm com 10 faces) ou volumes maciços não-painel (> 120mm esp.)
        if ((comp.faceCount <= 10 && d0 <= 10 && d1 <= 12) || d0 > 120) {
          continue;
        }

        compIdx++;
        const nm = comps.length > 1 ? `${g.rawName}_${compIdx}` : g.rawName;
        const mHdr = g.rawName.match(/^\d+(?:\.\d+)?mm_MDF_[A-Za-z0-9_]+?_TURG[A-Za-z0-9]+_(.+)$/i)
          || g.rawName.match(/^\d+(?:\.\d+)?mm_MDF_[A-Za-z0-9]+_(.+)$/i);
        candidateItems.push({
          rawName: g.rawName,
          instanceName: nm,
          isCortecloud: Boolean(mHdr),
          body: mHdr ? mHdr[1] : nm,
          comp
        });
      }
    }

    if (candidateItems.length === 0) return null;

    const prefixHelper = stripModulePrefixFromBodies(candidateItems);
    const rawPieces = candidateItems.map(item => {
      const shortName = item.isCortecloud
        ? prefixHelper.extractShort(item.body, modIdClean)
        : item.body;
      const dims = [item.comp.dx, item.comp.dy, item.comp.dz].sort((a, b) => a - b);
      let cat = classifyPiece(shortName);
      if (cat === 'porta' && (dims[1] < 100 || dims[2] < 150)) {
        cat = 'caixa';
      }
      return {
        rawName: item.rawName,
        shortName,
        isGenericCad: !item.isCortecloud && isGenericCadName(shortName),
        cat,
        x0: item.comp.x0, x1: item.comp.x1,
        y0: item.comp.y0, y1: item.comp.y1,
        z0: item.comp.z0, z1: item.comp.z1,
        mtls: item.comp.mtls,
        mtlAreas: item.comp.mtlAreas
      };
    });

    let core = rawPieces.filter(p => p.cat !== 'fundo' && p.cat !== 'travessa');
    if (core.length === 0) core = rawPieces;
    const coreX0 = Math.min(...core.map(p => p.x0));
    const coreX1 = Math.max(...core.map(p => p.x1));
    const coreZ0 = Math.min(...core.map(p => p.z0));
    const coreZ1 = Math.max(...core.map(p => p.z1));
    const coreW = coreX1 - coreX0;
    const coreH = coreZ1 - coreZ0;

    const mapXToU = (xVal) => invertX ? (coreX1 - xVal) : (xVal - coreX0);

    const partsLocal = rawPieces.map(rp => {
      const ua = mapXToU(rp.x0), ub = mapXToU(rp.x1);
      let u0 = +Math.min(ua, ub).toFixed(2);
      let u1 = +Math.max(ua, ub).toFixed(2);
      const y0 = +rp.y0.toFixed(2);
      const y1 = +rp.y1.toFixed(2);
      let z0 = +(rp.z0 - coreZ0).toFixed(2);
      let z1 = +(rp.z1 - coreZ0).toFixed(2);

      const duReal = +(u1 - u0).toFixed(1);
      const dyReal = +(y1 - y0).toFixed(1);
      const dzReal = +(z1 - z0).toFixed(1);
      const dimsSorted = [duReal, dyReal, dzReal].sort((a, b) => a - b);
      const espReal = dimsSorted[0], largReal = dimsSorted[1], compReal = dimsSorted[2];

      const outOfU = (u0 < -15 || u1 > coreW + 15);
      const outOfZ = (z0 < -15 || z1 > coreH + 15);
      if ((rp.cat === 'fundo' || rp.cat === 'travessa') && (outOfU || outOfZ)) {
        if (dzReal <= coreW + 10 && duReal <= coreH + 10) {
          const newDu = dzReal, newDz = duReal;
          u0 = +(0.5 * (coreW - newDu)).toFixed(2);
          u1 = +(u0 + newDu).toFixed(2);
          if (rp.cat === 'travessa') {
            const tampoVals = core.filter(p => p.shortName.includes('tampo') || p.shortName.includes('travessa_dianteira')).map(p => p.z0 - coreZ0);
            const tampoZ0 = tampoVals.length ? Math.min(...tampoVals) : (coreH - 18);
            z1 = +tampoZ0.toFixed(2);
            z0 = +(z1 - newDz).toFixed(2);
          } else {
            const baseVals = core.filter(p => p.shortName.includes('base_inferior')).map(p => p.z0 - coreZ0);
            const baseZ = baseVals.length ? Math.min(...baseVals) : 0;
            z0 = +(baseZ + 10.5).toFixed(2);
            z1 = +(z0 + newDz).toFixed(2);
          }
        }
      }

      const mtl = pickPrimaryMtl(rp.mtls, rp.mtlAreas, rp.rawName, espReal, mtlDb);

      return {
        rawName: rp.rawName,
        shortName: rp.shortName,
        isGenericCad: rp.isGenericCad,
        customFriendlyName: null,
        cat: rp.cat,
        u0, u1, y0, y1, z0, z1,
        du: +(u1 - u0).toFixed(1),
        dy: +(y1 - y0).toFixed(1),
        dz: +(z1 - z0).toFixed(1),
        compReal, largReal, espReal,
        mtlCode: mtl.code,
        mtlLabel: mtl.label,
        mtlHex: mtl.hex,
        hingeSide: null,
        hingeZs: [],
        hingeUs: []
      };
    });

    const uMin = Math.min(...partsLocal.map(p => p.u0));
    if (Math.abs(uMin) > 0.01) {
      partsLocal.forEach(p => {
        p.u0 = +(p.u0 - uMin).toFixed(2);
        p.u1 = +(p.u1 - uMin).toFixed(2);
        p.du = +(p.u1 - p.u0).toFixed(1);
      });
    }
    const yMin = Math.min(...partsLocal.map(p => p.y0));
    const yMax = Math.max(...partsLocal.map(p => p.y1));
    const zMin = Math.min(...partsLocal.map(p => p.z0));
    let zMax = Math.max(...partsLocal.map(p => p.z1));
    if (Math.abs(zMin) > 0.01) {
      partsLocal.forEach(p => {
        p.z0 = +(p.z0 - zMin).toFixed(2);
        p.z1 = +(p.z1 - zMin).toFixed(2);
        p.dz = +(p.z1 - p.z0).toFixed(1);
      });
      zMax = +(zMax - zMin).toFixed(1);
    }

    const totalW = +Math.max(...partsLocal.map(p => p.u1)).toFixed(1);
    const totalH = +zMax.toFixed(1);
    const totalD = +(yMax - yMin).toFixed(1);

    // Classifica geometricamente peças genéricas adicionadas em CAD (Sólido1, Sólido2, etc.)
    for (const p of partsLocal) {
      if (!p.isGenericCad) continue;
      if (p.du <= 40 && p.dy >= 80 && p.dz >= 80) {
        if (p.u0 <= 25) {
          p.cat = 'tamponamento';
          p.customFriendlyName = 'Lateral Externa Esquerda';
        } else if (p.u1 >= totalW - 25) {
          p.cat = 'tamponamento';
          p.customFriendlyName = 'Lateral Externa Direita';
        } else {
          p.cat = 'divisoria';
          p.customFriendlyName = 'Divisória Vertical';
        }
      } else if (p.dy <= 40 && p.du >= 80 && p.dz >= 80) {
        if (p.y1 >= yMax - 45) {
          p.cat = p.espReal <= 9 ? 'fundo' : 'painel';
          p.customFriendlyName = p.espReal <= 9 ? 'Fundo Traseiro' : 'Painel / Fundo Traseiro';
        } else if (p.y0 <= yMin + 45 && p.dz <= 160) {
          p.cat = 'tamponamento';
          p.customFriendlyName = 'Tamponamento Frontal';
        } else {
          p.cat = 'painel';
          p.customFriendlyName = 'Painel Vertical';
        }
      } else if (p.dz <= 40 && p.du >= 80 && p.dy >= 80) {
        if (p.z1 >= totalH - 25) {
          p.cat = 'caixa';
          p.customFriendlyName = 'Tampo Superior';
        } else if (p.z0 <= 25 && p.dy >= totalD * 0.6) {
          p.cat = 'caixa';
          p.customFriendlyName = 'Base Inferior';
        } else {
          p.cat = 'prateleira';
          p.customFriendlyName = 'Prateleira / Tampo de Nicho';
        }
      }
    }

    // Transforma canecos Ø35mm e furos piloto para o mesmo sistema local (u, y, z)
    const normBox = (c) => {
      const ua = mapXToU(c.x0) - (Math.abs(uMin) > 0.01 ? uMin : 0);
      const ub = mapXToU(c.x1) - (Math.abs(uMin) > 0.01 ? uMin : 0);
      const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
      const z0 = (c.z0 - coreZ0) - (Math.abs(zMin) > 0.01 ? zMin : 0);
      const z1 = (c.z1 - coreZ0) - (Math.abs(zMin) > 0.01 ? zMin : 0);
      return {
        u0, u1, y0: c.y0, y1: c.y1, z0, z1,
        uc: 0.5 * (u0 + u1),
        yc: 0.5 * (c.y0 + c.y1),
        zc: 0.5 * (z0 + z1)
      };
    };
    const hingeCups = hingeCupsRaw.map(normBox);
    const pilotHoles = pilotHolesRaw.map(normBox);

    // Determina geometricamente o lado de abertura e posições das dobradiças de cada porta individual
    const vertSupports = partsLocal.filter(s =>
      s.cat !== 'porta' && s.cat !== 'gaveta_frente' && s.cat !== 'fundo' &&
      s.du <= 45 && s.dy >= 85 && s.dz >= 120
    );

    for (const d of partsLocal) {
      if (d.cat !== 'porta') continue;
      const cupsOnDoor = hingeCups.filter(c =>
        c.uc >= d.u0 - 15 && c.uc <= d.u1 + 15 &&
        c.zc >= d.z0 - 15 && c.zc <= d.z1 + 15 &&
        c.yc >= d.y0 - 20 && c.yc <= d.y1 + 25
      );

      const snLow = d.shortName.toLowerCase();
      const cupSpanU = cupsOnDoor.length >= 2 ? (Math.max(...cupsOnDoor.map(c => c.uc)) - Math.min(...cupsOnDoor.map(c => c.uc))) : 0;
      const cupSpanZ = cupsOnDoor.length >= 2 ? (Math.max(...cupsOnDoor.map(c => c.zc)) - Math.min(...cupsOnDoor.map(c => c.zc))) : 0;
      const isBasculante = snLow.includes('basculante') ||
        (cupsOnDoor.length >= 2 && cupSpanU > d.du * 0.35 && cupSpanZ <= 40 &&
          (Math.min(...cupsOnDoor.map(c => c.zc)) > d.z1 - 85 || Math.max(...cupsOnDoor.map(c => c.zc)) < d.z0 + 85));

      if (isBasculante) {
        const avgZ = cupsOnDoor.length
          ? cupsOnDoor.reduce((a, c) => a + c.zc, 0) / cupsOnDoor.length
          : d.z1;
        d.hingeSide = Math.abs(avgZ - d.z1) <= Math.abs(avgZ - d.z0) ? 'T' : 'B';
        d.hingeUs = cupsOnDoor.length
          ? clusterCoords(cupsOnDoor.map(c => c.uc), 55)
          : [+(d.u0 + Math.min(100, d.du * 0.2)).toFixed(1), +(d.u1 - Math.min(100, d.du * 0.2)).toFixed(1)];
        d.hingeZs = d.hingeUs.map(() => +(d.hingeSide === 'T' ? d.z1 - 22 : d.z0 + 22).toFixed(1));
        continue;
      }

      // Verifica quais bordas (Esquerda / Direita) possuem painel estrutural vertical (lateral ou divisória) atrás da porta
      const matchingSupports = vertSupports.filter(s => {
        const zOverlap = Math.min(s.z1, d.z1) - Math.max(s.z0, d.z0);
        return zOverlap >= Math.min(100, d.dz * 0.35) && s.y1 > d.y0 + 10;
      });
      const leftSupports = matchingSupports.filter(s =>
        Math.abs(s.u0 - d.u0) <= 28 || Math.abs(s.u1 - d.u0) <= 28 || (d.u0 >= s.u0 - 8 && d.u0 <= s.u1 + 8)
      );
      const rightSupports = matchingSupports.filter(s =>
        Math.abs(s.u0 - d.u1) <= 28 || Math.abs(s.u1 - d.u1) <= 28 || (d.u1 >= s.u0 - 8 && d.u1 <= s.u1 + 8)
      );

      if (leftSupports.length > 0 && rightSupports.length === 0) {
        // Vão duplo: borda direita está no ar (encontro central de portas), dobradiça obrigatoriamente na lateral/divisória à esquerda
        d.hingeSide = 'L';
      } else if (rightSupports.length > 0 && leftSupports.length === 0) {
        // Vão duplo: borda esquerda está no ar, dobradiça obrigatoriamente na lateral/divisória à direita
        d.hingeSide = 'R';
      } else if (cupsOnDoor.length > 0) {
        // Vão simples (apoio dos dois lados): posição real dos canecos Ø35mm define o lado
        const avgU = cupsOnDoor.reduce((a, c) => a + c.uc, 0) / cupsOnDoor.length;
        d.hingeSide = Math.abs(avgU - d.u0) <= Math.abs(avgU - d.u1) ? 'L' : 'R';
      } else {
        // Sem canecos: verifica furos piloto frontais nos apoios esquerdo vs direito
        const frontPilots = pilotHoles.filter(h => h.yc >= d.y0 - 5 && h.yc <= d.y1 + 80 && h.zc >= d.z0 && h.zc <= d.z1);
        const leftPilots = frontPilots.filter(h => Math.abs(h.uc - d.u0) <= 30).length;
        const rightPilots = frontPilots.filter(h => Math.abs(h.uc - d.u1) <= 30).length;
        if (leftPilots !== rightPilots) {
          d.hingeSide = leftPilots > rightPilots ? 'L' : 'R';
        } else {
          const hasEsq = snLow.includes('esquerda') || snLow.includes('_esq');
          const hasDir = snLow.includes('direita') || snLow.includes('_dir');
          if (hasEsq) d.hingeSide = invertX ? 'R' : 'L';
          else if (hasDir) d.hingeSide = invertX ? 'L' : 'R';
          else d.hingeSide = 'L';
        }
      }

      // Posições Z exatas das dobradiças da porta
      const sideTargetU = d.hingeSide === 'L' ? d.u0 : d.u1;
      const sidePilots = pilotHoles.filter(h =>
        h.yc >= d.y0 - 5 && h.yc <= d.y1 + 80 &&
        h.zc >= d.z0 && h.zc <= d.z1 &&
        Math.abs(h.uc - sideTargetU) <= 32
      );
      if (sidePilots.length >= 2) {
        d.hingeZs = clusterCoords(sidePilots.map(h => h.zc), 55);
      } else if (cupsOnDoor.length > 0) {
        d.hingeZs = clusterCoords(cupsOnDoor.map(c => c.zc), 55);
      }
      if (!d.hingeZs || d.hingeZs.length === 0) {
        const nH = d.dz > 2100 ? 5 : (d.dz > 1600 ? 4 : (d.dz > 1000 ? 3 : 2));
        const margin = Math.min(100, d.dz * 0.18);
        for (let k = 0; k < nH; k++) {
          d.hingeZs.push(+(d.z0 + margin + (nH > 1 ? k * ((d.z1 - d.z0 - 2 * margin) / (nH - 1)) : 0)).toFixed(1));
        }
      }
    }

    // Extrai ambiente e título amigáveis do módulo
    let ambiente = metaObj.ambiente || '';
    let titulo = metaObj.titulo || '';
    const refPrefix = prefixHelper.commonPrefix || metaObj.modId || '';
    if ((!ambiente || !titulo || titulo === metaObj.modId) && refPrefix) {
      const cleanTokens = refPrefix.split('_').filter(Boolean);
      if (cleanTokens.length >= 2 && !metaObj.ambiente) {
        ambiente = cleanTokens[0];
        titulo = cleanTokens.slice(1).join(' ').replace(/\bAereo\b/gi, 'Aéreo');
      } else if (!titulo || titulo === metaObj.modId) {
        titulo = cleanTokens.join(' ').replace(/\bAereo\b/gi, 'Aéreo');
      }
    }
    ambiente = ambiente || 'Geral';
    titulo = titulo || 'Móvel';

    return {
      num: metaObj.num || '01',
      id: metaObj.modId || refPrefix || 'Modulo',
      ambiente,
      titulo,
      title: `${ambiente} — ${titulo}`,
      W: totalW,
      H: totalH,
      D: totalD,
      parts: partsLocal,
      dims: {
        W: totalW,
        H: totalH,
        D: totalD,
        yMin, yMax
      }
    };
  }

  function buildBOM(parts) {
    const map = new Map();
    for (const p of parts) {
      const name = friendlyPieceName(p);
      let obs = '';
      if (p.cat === 'porta') {
        const nFuros = p.hingeZs && p.hingeZs.length ? p.hingeZs.length : 2;
        if (p.hingeSide === 'T') obs = `${nFuros}x furo Ø35mm (basculante superior)`;
        else if (p.hingeSide === 'B') obs = `${nFuros}x furo Ø35mm (basculante inferior)`;
        else {
          const lado = p.hingeSide === 'L' ? 'Esquerda' : 'Direita';
          obs = `${nFuros}x furo Ø35mm (dobr. à ${lado})`;
        }
      } else if (p.cat === 'fundo' && p.espReal <= 6.5) {
        obs = 'Fundo 6mm (encaixe em rasgo)';
      } else if (p.cat === 'painel') {
        obs = 'Painel estrutural / fundo';
      } else if (p.cat === 'gaveta_frente') {
        obs = 'Frente externa de gaveta';
      } else if (p.cat === 'gaveta_corpo') {
        obs = 'Corpo de gaveta';
      } else if (p.cat === 'travessa') {
        obs = 'Travessa de reforço / fixação';
      } else if (p.cat === 'prateleira') {
        obs = p.customFriendlyName ? 'Prateleira / tampo de nicho' : 'Prateleira interna';
      } else if (p.cat === 'tamponamento') {
        obs = p.customFriendlyName ? 'Lateral estendida / tamponamento' : 'Tamponamento / moldura externa';
      } else if (p.cat === 'ripado') {
        obs = 'Ripa sobre painel';
      }

      const key = `${name}|${p.compReal}|${p.largReal}|${p.espReal}|${p.mtlLabel}|${obs}`;
      if (!map.has(key)) {
        map.set(key, {
          name, qtd: 0,
          comp: p.compReal, larg: p.largReal, esp: p.espReal,
          mat: p.mtlLabel, mtlCode: p.mtlCode, hex: p.mtlHex, obs
        });
      }
      map.get(key).qtd += 1;
    }
    const items = Array.from(map.values());
    items.forEach((it, idx) => { it.item = idx + 1; });
    return items;
  }

  function summarizeHardware(parts) {
    const list = Array.isArray(parts) ? parts : (parts && parts.parts ? parts.parts : []);
    const portas = list.filter(p => p.cat === 'porta');
    const nHinges = portas.reduce((acc, p) => acc + (p.hingeZs && p.hingeZs.length ? p.hingeZs.length : 2), 0);
    const gavFrentes = list.filter(p => p.cat === 'gaveta_frente');
    const gavLats = list.filter(p => p.cat === 'gaveta_corpo' && p.shortName.includes('lateral'));
    const corrLen = gavLats.length ? Math.round(Math.max(...gavLats.map(p => p.dy))) : 0;

    const lines = [];
    if (portas.length) {
      const nL = portas.filter(p => p.hingeSide === 'L').length;
      const nR = portas.filter(p => p.hingeSide === 'R').length;
      const nB = portas.filter(p => p.hingeSide === 'T' || p.hingeSide === 'B').length;
      const detail = [];
      if (nL || nR) detail.push(`${nL} esq. / ${nR} dir.`);
      if (nB) detail.push(`${nB} basc.`);
      lines.push(`${nHinges}x Dobradiças caneco Ø35mm (${portas.length} portas: ${detail.join(', ')})`);
    }
    if (gavFrentes.length) {
      lines.push(`${gavFrentes.length}x Pares de corrediças telescópicas${corrLen ? ` (${corrLen}mm)` : ''}`);
    }
    lines.push('Fixação estrutural c/ Minifix, cavilhas e parafusos');
    if (list.some(p => p.cat === 'travessa')) {
      lines.push('Fixação / travamento traseiro via travessas de reforço');
    }
    lines.push('Fita de borda PVC na cor correspondente nas bordas aparentes');
    return lines;
  }

  function extractHardwareItems(parts) {
    const list = Array.isArray(parts) ? parts : (parts && parts.parts ? parts.parts : []);
    const portas = list.filter(p => p.cat === 'porta');
    const nHinges = portas.reduce((acc, p) => acc + (p.hingeZs && p.hingeZs.length ? p.hingeZs.length : 2), 0);
    const gavFrentes = list.filter(p => p.cat === 'gaveta_frente');
    const gavLats = list.filter(p => p.cat === 'gaveta_corpo' && p.shortName.includes('lateral'));
    const corrLen = gavLats.length ? Math.round(Math.max(...gavLats.map(p => p.dy))) : 0;
    const out = [];
    if (nHinges > 0) out.push({ name: 'Dobradiça Caneco Ø35mm c/ Amortecedor', qtd: nHinges });
    if (gavFrentes.length > 0) {
      out.push({ name: `Par de Corrediças${corrLen ? ` ${corrLen}mm` : ''}`, qtd: gavFrentes.length });
    }
    return out;
  }

  function isPartCoveredInUZ(part, occluders, ratioThreshold = 0.55) {
    if (!occluders || occluders.length === 0) return false;
    const area = Math.max(1, part.du * part.dz);
    let covered = 0;
    for (const occ of occluders) {
      const iu = Math.max(0, Math.min(part.u1, occ.u1) - Math.max(part.u0, occ.u0));
      const iz = Math.max(0, Math.min(part.z1, occ.z1) - Math.max(part.z0, occ.z0));
      covered += iu * iz;
    }
    return (covered / area) >= ratioThreshold;
  }

  function getTopPlanParts(parts, W, H) {
    const isTopCap = (p) => (
      (p.dz <= 40 && p.du >= W * 0.45 && p.z1 >= H - 48) ||
      p.shortName.toLowerCase().includes('tamponamento_superior')
    );
    const filtered = parts.filter(p => !isTopCap(p));
    const hasInteriorOrWalls = filtered.some(p =>
      ['porta', 'prateleira', 'divisoria', 'gaveta_frente', 'gaveta_corpo', 'fundo', 'caixa', 'tamponamento'].includes(p.cat)
    );
    const baseList = (filtered.length > 0 && hasInteriorOrWalls) ? filtered : parts.slice();
    // Desenha chapas horizontais primeiro e paredes/divisórias/portas verticais por cima
    return baseList.slice().sort((a, b) => {
      const aVert = a.dz > 45 ? 1 : 0;
      const bVert = b.dz > 45 ? 1 : 0;
      if (aVert !== bVert) return aVert - bVert;
      return (a.z0 + a.z1) - (b.z0 + b.z1);
    });
  }

  /* ==========================================================================
   * 3. PROJEÇÃO ISOMÉTRICA 3D VETORIAL (PAINTER'S SUBDIVIDIDO + HLR)
   * ========================================================================== */
  function vecNorm(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function vecCross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function vecDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  function buildIsoScene(partsSubset, maxDim) {
    if (!partsSubset || partsSubset.length === 0) return { quads: [], segs: [] };
    const viewDir = vecNorm([-0.55, -0.72, 0.42]);
    const rightVec = vecNorm(vecCross([0, 0, 1], viewDir));
    const screenUp = vecNorm(vecCross(viewDir, rightVec));
    const lightDir = vecNorm([-0.45, -0.60, 0.66]);

    const step = Math.max(45, Math.min(140, maxDim / 15));
    const edgeStep = Math.max(22, Math.min(70, maxDim / 26));
    const proj = (pt) => [vecDot(pt, rightVec), vecDot(pt, screenUp), vecDot(pt, viewDir)];

    const quads = [];
    for (const p of partsSubset) {
      const { u0, u1, y0, y1, z0, z1, mtlHex } = p;
      if (u1 <= u0 || y1 <= y0 || z1 <= z0) continue;
      const faces = [
        { n: [-1, 0, 0], o: [u0, y0, z0], ea: [0, 1, 0], la: y1 - y0, eb: [0, 0, 1], lb: z1 - z0 },
        { n: [1, 0, 0],  o: [u1, y0, z0], ea: [0, 1, 0], la: y1 - y0, eb: [0, 0, 1], lb: z1 - z0 },
        { n: [0, -1, 0], o: [u0, y0, z0], ea: [1, 0, 0], la: u1 - u0, eb: [0, 0, 1], lb: z1 - z0 },
        { n: [0, 1, 0],  o: [u0, y1, z0], ea: [1, 0, 0], la: u1 - u0, eb: [0, 0, 1], lb: z1 - z0 },
        { n: [0, 0, -1], o: [u0, y0, z0], ea: [1, 0, 0], la: u1 - u0, eb: [0, 1, 0], lb: y1 - y0 },
        { n: [0, 0, 1],  o: [u0, y0, z1], ea: [1, 0, 0], la: u1 - u0, eb: [0, 1, 0], lb: y1 - y0 }
      ];
      for (const f of faces) {
        if (vecDot(f.n, viewDir) <= 0) continue;
        const ndotl = Math.max(0, vecDot(f.n, lightDir));
        let shade = 0.78 + 0.24 * ndotl;
        if (Math.abs(f.n[2]) > 0.9) shade = Math.min(1.02, shade + 0.04);
        else if (Math.abs(f.n[0]) > 0.9) shade *= 0.94;
        const col = shadeHex(mtlHex, shade);

        const na = Math.max(1, Math.min(22, Math.ceil(f.la / step)));
        const nb = Math.max(1, Math.min(22, Math.ceil(f.lb / step)));
        const da = f.la / na, db = f.lb / nb;
        for (let ia = 0; ia < na; ia++) {
          for (let ib = 0; ib < nb; ib++) {
            const p00 = [f.o[0] + ia * da * f.ea[0] + ib * db * f.eb[0], f.o[1] + ia * da * f.ea[1] + ib * db * f.eb[1], f.o[2] + ia * da * f.ea[2] + ib * db * f.eb[2]];
            const p10 = [p00[0] + da * f.ea[0], p00[1] + da * f.ea[1], p00[2] + da * f.ea[2]];
            const p11 = [p10[0] + db * f.eb[0], p10[1] + db * f.eb[1], p10[2] + db * f.eb[2]];
            const p01 = [p00[0] + db * f.eb[0], p00[1] + db * f.eb[1], p00[2] + db * f.eb[2]];
            const q0 = proj(p00), q1 = proj(p10), q2 = proj(p11), q3 = proj(p01);
            const depth = 0.25 * (q0[2] + q1[2] + q2[2] + q3[2]);
            quads.push({ depth, pts: [[q0[0], q0[1]], [q1[0], q1[1]], [q2[0], q2[1]], [q3[0], q3[1]]], col });
          }
        }
      }
    }
    quads.sort((a, b) => a.depth - b.depth);

    const invD = viewDir.map(d => Math.abs(d) > 1e-9 ? 1 / d : 1e12);
    const boxes = partsSubset.map(p => [p.u0, p.u1, p.y0, p.y1, p.z0, p.z1]);
    const segs = [];
    const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const edgeNormals = [
      [[0, -1, 0], [0, 0, -1]], [[1, 0, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, -1]], [[-1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [0, 0, 1]],  [[1, 0, 0], [0, 0, 1]],  [[0, 1, 0], [0, 0, 1]],  [[-1, 0, 0], [0, 0, 1]],
      [[-1, 0, 0], [0, -1, 0]], [[1, 0, 0], [0, -1, 0]], [[1, 0, 0], [0, 1, 0]],  [[-1, 0, 0], [0, 1, 0]]
    ];

    for (let idxB = 0; idxB < partsSubset.length; idxB++) {
      const p = partsSubset[idxB];
      const { u0, u1, y0, y1, z0, z1 } = p;
      if (u1 <= u0 || y1 <= y0 || z1 <= z0) continue;
      const corners = [
        [u0, y0, z0], [u1, y0, z0], [u1, y1, z0], [u0, y1, z0],
        [u0, y0, z1], [u1, y0, z1], [u1, y1, z1], [u0, y1, z1]
      ];
      for (let ei = 0; ei < edgePairs.length; ei++) {
        const [n1, n2] = edgeNormals[ei];
        if (vecDot(n1, viewDir) <= 0 && vecDot(n2, viewDir) <= 0) continue;
        const a = corners[edgePairs[ei][0]], b = corners[edgePairs[ei][1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const nseg = Math.max(1, Math.min(32, Math.ceil(len / edgeStep)));
        let runStart = -1;

        for (let k = 0; k < nseg; k++) {
          const tm = (k + 0.5) / nseg;
          const tx = a[0] + tm * (b[0] - a[0]) + viewDir[0] * 1.2;
          const ty = a[1] + tm * (b[1] - a[1]) + viewDir[1] * 1.2;
          const tz = a[2] + tm * (b[2] - a[2]) + viewDir[2] * 1.2;
          let occ = false;
          for (let jb = 0; jb < boxes.length; jb++) {
            if (jb === idxB) continue;
            const bx = boxes[jb];
            const eps = (bx[1] - bx[0] > 2 && bx[3] - bx[2] > 2 && bx[5] - bx[4] > 2) ? 0.8 : 0.1;
            const t1x = (bx[0] + eps - tx) * invD[0], t2x = (bx[1] - eps - tx) * invD[0];
            const t1y = (bx[2] + eps - ty) * invD[1], t2y = (bx[3] - eps - ty) * invD[1];
            const t1z = (bx[4] + eps - tz) * invD[2], t2z = (bx[5] - eps - tz) * invD[2];
            const tmin = Math.max(Math.min(t1x, t2x), Math.min(t1y, t2y), Math.min(t1z, t2z));
            const tmax = Math.min(Math.max(t1x, t2x), Math.max(t1y, t2y), Math.max(t1z, t2z));
            if (tmax > Math.max(tmin, 0.5)) { occ = true; break; }
          }
          if (!occ) {
            if (runStart < 0) runStart = k;
          } else if (runStart >= 0) {
            const ts = runStart / nseg, te = k / nseg;
            const ps = proj([a[0] + ts * (b[0] - a[0]), a[1] + ts * (b[1] - a[1]), a[2] + ts * (b[2] - a[2])]);
            const pe = proj([a[0] + te * (b[0] - a[0]), a[1] + te * (b[1] - a[1]), a[2] + te * (b[2] - a[2])]);
            segs.push([[ps[0], ps[1]], [pe[0], pe[1]]]);
            runStart = -1;
          }
        }
        if (runStart >= 0) {
          const ts = runStart / nseg;
          const ps = proj([a[0] + ts * (b[0] - a[0]), a[1] + ts * (b[1] - a[1]), a[2] + ts * (b[2] - a[2])]);
          const pe = proj(b);
          segs.push([[ps[0], ps[1]], [pe[0], pe[1]]]);
        }
      }
    }
    return { quads, segs };
  }

  /* ==========================================================================
   * 4. GERADOR DXF NATIVO (AC1009 / R12, MILÍMETROS 1:1, 0 ERROS NO AUDIT)
   * ========================================================================== */
  function dxfCleanText(s) {
    return String(s || '').replace(/[\r\n]+/g, ' ');
  }

  function dxfLayerForPart(p) {
    if (p.cat === 'porta') return 'PORTAS';
    if (p.cat === 'gaveta_frente' || p.cat === 'gaveta_corpo') return 'GAVETAS';
    if (p.cat === 'prateleira') return 'PRATELEIRAS';
    if (p.cat === 'fundo') return 'FUNDO';
    return 'CAIXARIA';
  }

  function generateModuleDXF(mod, bom, company, serviceInfo = {}) {
    const comp = normalizeCompany(company);
    const parts = mod.parts;
    const { W, H, D, yMin } = mod.dims;
    const yShift = -yMin;
    const dataGen = serviceInfo.date || formatDateBR();
    const svcNum = serviceInfo.serviceNumber || '';
    const clientName = serviceInfo.clientName || 'Cliente';

    const ent = [];
    const addLine = (x0, y0, x1, y1, layer) => {
      ent.push(
        '0', 'LINE', '8', layer,
        '10', x0.toFixed(3), '20', y0.toFixed(3), '30', '0.0',
        '11', x1.toFixed(3), '21', y1.toFixed(3), '31', '0.0'
      );
    };
    const addRect = (x0, y0, x1, y1, layer) => {
      addLine(x0, y0, x1, y0, layer);
      addLine(x1, y0, x1, y1, layer);
      addLine(x1, y1, x0, y1, layer);
      addLine(x0, y1, x0, y0, layer);
    };
    const addText = (x, y, txt, height, layer, rot = 0, halign = 0) => {
      ent.push(
        '0', 'TEXT', '8', layer,
        '10', x.toFixed(3), '20', y.toFixed(3), '30', '0.0',
        '40', height.toFixed(2),
        '1', dxfCleanText(txt),
        '50', String(rot),
        '7', 'STANDARD'
      );
      if (halign !== 0) {
        ent.push('72', String(halign), '11', x.toFixed(3), '21', y.toFixed(3), '31', '0.0');
      }
    };

    const refSz = Math.max(W, H, D, 400);
    const txtH = Math.max(14, +(refSz * 0.016).toFixed(1));
    const tick = txtH * 0.45;

    const addDimH = (x0, x1, yBase, offset, customLbl) => {
      if (Math.abs(x1 - x0) < 0.5) return;
      const yl = yBase + offset;
      const sign = offset >= 0 ? 1 : -1;
      addLine(x0, yBase + sign * 8, x0, yl + sign * tick * 1.4, 'COTAS');
      addLine(x1, yBase + sign * 8, x1, yl + sign * tick * 1.4, 'COTAS');
      addLine(x0, yl, x1, yl, 'COTAS');
      addLine(x0 - tick, yl - tick, x0 + tick, yl + tick, 'COTAS');
      addLine(x1 - tick, yl - tick, x1 + tick, yl + tick, 'COTAS');
      const lbl = customLbl != null ? customLbl : fmtNum(Math.abs(x1 - x0));
      addText(0.5 * (x0 + x1), yl + (sign > 0 ? txtH * 0.45 : -txtH * 1.35), lbl, txtH * 0.9, 'COTAS', 0, 1);
    };

    const addDimV = (y0, y1, xBase, offset, customLbl) => {
      if (Math.abs(y1 - y0) < 0.5) return;
      const xl = xBase + offset;
      const sign = offset >= 0 ? 1 : -1;
      addLine(xBase + sign * 8, y0, xl + sign * tick * 1.4, y0, 'COTAS');
      addLine(xBase + sign * 8, y1, xl + sign * tick * 1.4, y1, 'COTAS');
      addLine(xl, y0, xl, y1, 'COTAS');
      addLine(xl - tick, y0 - tick, xl + tick, y0 + tick, 'COTAS');
      addLine(xl - tick, y1 - tick, xl + tick, y1 + tick, 'COTAS');
      const lbl = customLbl != null ? customLbl : fmtNum(Math.abs(y1 - y0));
      addText(xl + (sign > 0 ? txtH * 1.25 : -txtH * 0.45), 0.5 * (y0 + y1), lbl, txtH * 0.9, 'COTAS', 90, 1);
    };

    const gapX = Math.max(450, W * 0.35, D * 0.5);
    const gapY = Math.max(450, H * 0.25, D * 0.5);
    const dimOff1 = Math.max(45, refSz * 0.042);
    const dimOff2 = dimOff1 * 2.15;
    const hasFront = parts.some(p => p.cat === 'porta' || p.cat === 'gaveta_frente');

    const topY = D + gapY + 750;
    const xC1 = 300;
    const xC2 = xC1 + W + gapX;
    const xC3 = xC2 + (hasFront ? (W + gapX) : 0);

    // 1. Vista Frontal Completa
    {
      const ox = xC1, oy = topY;
      addText(ox, oy + H + dimOff2 + txtH * 2.6, '1. VISTA FRONTAL', txtH * 1.35, 'TEXTOS');
      const frontOccluders = parts.filter(p => p.cat === 'porta' || p.cat === 'gaveta_frente');
      for (const p of parts) {
        if (p.cat === 'porta' || p.cat === 'gaveta_frente') continue;
        if (['gaveta_corpo', 'prateleira', 'fundo', 'travessa'].includes(p.cat) && isPartCoveredInUZ(p, frontOccluders)) {
          continue;
        }
        addRect(ox + p.u0, oy + p.z0, ox + p.u1, oy + p.z1, dxfLayerForPart(p));
      }
      for (const p of frontOccluders) {
        const x0 = ox + p.u0, x1 = ox + p.u1, z0 = oy + p.z0, z1 = oy + p.z1;
        addRect(x0, z0, x1, z1, dxfLayerForPart(p));
        if (p.cat === 'porta') {
          const uc = 0.5 * (x0 + x1), zc = 0.5 * (z0 + z1);
          if (p.hingeSide === 'T') {
            addLine(x0, z1, uc, z0, 'ABERTURA_PORTA');
            addLine(uc, z0, x1, z1, 'ABERTURA_PORTA');
          } else if (p.hingeSide === 'B') {
            addLine(x0, z0, uc, z1, 'ABERTURA_PORTA');
            addLine(uc, z1, x1, z0, 'ABERTURA_PORTA');
          } else if (p.hingeSide === 'L') {
            addLine(x0, z0, x1, zc, 'ABERTURA_PORTA');
            addLine(x1, zc, x0, z1, 'ABERTURA_PORTA');
          } else {
            addLine(x1, z0, x0, zc, 'ABERTURA_PORTA');
            addLine(x0, zc, x1, z1, 'ABERTURA_PORTA');
          }
        }
      }
      addDimH(ox, ox + W, oy + H, dimOff2);
      addDimV(oy, oy + H, ox, -dimOff2);
      const portas = parts.filter(p => p.cat === 'porta').sort((a, b) => a.u0 - b.u0);
      if (portas.length > 1 && portas.length <= 6) {
        portas.forEach(pr => addDimH(ox + pr.u0, ox + pr.u1, oy + H, dimOff1));
      }
    }

    // 2. Vista Frontal Interna
    if (hasFront) {
      const ox = xC2, oy = topY;
      addText(ox, oy + H + dimOff2 + txtH * 2.6, '2. VISTA FRONTAL INTERNA (SEM PORTAS/FRENTES)', txtH * 1.35, 'TEXTOS');
      for (const p of parts) {
        if (p.cat === 'porta' || p.cat === 'gaveta_frente') continue;
        const lyr = p.cat === 'travessa' ? 'LINHA_OCULTA' : dxfLayerForPart(p);
        addRect(ox + p.u0, oy + p.z0, ox + p.u1, oy + p.z1, lyr);
      }
      addDimH(ox, ox + W, oy + H, dimOff2);
      addDimV(oy, oy + H, ox + W, dimOff1);
    }

    // 3. Corte Transversal A-A
    {
      const ox = xC3, oy = topY;
      addText(ox, oy + H + dimOff2 + txtH * 2.6, 'CORTE TRANSVERSAL A-A (LATERAL)', txtH * 1.35, 'TEXTOS');
      const seen = new Set();
      const secList = parts.filter(p => p.cat !== 'divisoria').slice().sort((a, b) => {
        const aCut = a.du > 45 ? 1 : 0;
        const bCut = b.du > 45 ? 1 : 0;
        return aCut - bCut;
      });
      for (const p of secList) {
        const key = `${p.cat}|${p.du > 45 ? 'C' : 'E'}|${p.y0}|${p.y1}|${p.z0}|${p.z1}`;
        if (seen.has(key)) continue;
        seen.add(key);
        addRect(ox + p.y0 + yShift, oy + p.z0, ox + p.y1 + yShift, oy + p.z1, dxfLayerForPart(p));
      }
      addDimH(ox, ox + D, oy + H, dimOff1);
      addDimV(oy, oy + H, ox + D, dimOff1);
      addText(ox, oy - txtH * 2.2, 'FRENTE', txtH * 0.9, 'TEXTOS');
      addText(ox + D, oy - txtH * 2.2, 'PAREDE', txtH * 0.9, 'TEXTOS', 0, 2);
    }

    // 4. Vista Superior
    {
      const ox = xC1, oy = 700;
      addText(ox, oy + D + dimOff2 + txtH * 2.0, 'VISTA SUPERIOR (PLANTA)', txtH * 1.35, 'TEXTOS');
      const drawTopList = getTopPlanParts(parts, W, H);
      for (const p of drawTopList) {
        addRect(ox + p.u0, oy + p.y0 + yShift, ox + p.u1, oy + p.y1 + yShift, dxfLayerForPart(p));
      }
      addDimH(ox, ox + W, oy + D, dimOff1);
      addDimV(oy, oy + D, ox, -dimOff1);
    }

    // 5. Vista Traseira
    {
      const ox = xC2, oy = 700;
      addText(ox, oy + Math.max(H, D) + dimOff2 + txtH * 2.0, 'VISTA TRASEIRA', txtH * 1.35, 'TEXTOS');
      const backOccluders = parts.filter(p => p.cat === 'fundo' || p.cat === 'painel');
      for (const p of parts) {
        if (['porta', 'gaveta_frente', 'gaveta_corpo', 'divisoria'].includes(p.cat)) continue;
        if (p.cat === 'prateleira' && isPartCoveredInUZ(p, backOccluders)) continue;
        addRect(ox + (W - p.u1), oy + p.z0, ox + (W - p.u0), oy + p.z1, dxfLayerForPart(p));
      }
      addDimH(ox, ox + W, oy + H, dimOff1);
      addDimV(oy, oy + H, ox, -dimOff1);
    }

    // 6. Perspectiva Isométrica 2D (HLR)
    {
      const isoX = xC3 + D + gapX;
      const { segs } = buildIsoScene(parts, Math.max(W, H, D));
      if (segs.length > 0) {
        let minSx = Infinity, minSy = Infinity, maxSy = -Infinity;
        for (const s of segs) {
          for (const pt of s) {
            if (pt[0] < minSx) minSx = pt[0];
            if (pt[1] < minSy) minSy = pt[1];
            if (pt[1] > maxSy) maxSy = pt[1];
          }
        }
        const sc = 0.75;
        const ox = isoX, oy = topY;
        addText(ox, oy + (maxSy - minSy) * sc + txtH * 2.5, 'PERSPECTIVA ISOMETRICA', txtH * 1.35, 'TEXTOS');
        for (const [p0, p1] of segs) {
          addLine(ox + (p0[0] - minSx) * sc, oy + (p0[1] - minSy) * sc, ox + (p1[0] - minSx) * sc, oy + (p1[1] - minSy) * sc, 'CAIXARIA');
        }
      }
    }

    // 7. Tabela de Lista de Peças + Carimbo Técnico Completo
    const tblY = 480;
    const rowH = Math.max(32, txtH * 1.8);
    const colW = [txtH * 4.5, txtH * 26, txtH * 4.5, txtH * 8, txtH * 8, txtH * 5.5, txtH * 25];
    const headers = ['ITEM', 'DESCRICAO', 'QTD', 'COMP.', 'LARG.', 'ESP.', 'MATERIAL'];
    const tw = colW.reduce((a, b) => a + b, 0);
    const tx = xC1;
    addText(tx, tblY + rowH * 0.6, `LISTA DE PECAS — ${mod.ambiente.toUpperCase()}: ${mod.titulo.toUpperCase()}`, txtH * 1.2, 'TEXTOS');
    const nr = bom.length + 1;
    for (let r = 0; r <= nr; r++) addLine(tx, tblY - r * rowH, tx + tw, tblY - r * rowH, 'CARIMBO');
    let cx = tx;
    for (let j = 0; j <= colW.length; j++) {
      addLine(cx, tblY, cx, tblY - nr * rowH, 'CARIMBO');
      if (j < colW.length) cx += colW[j];
    }
    cx = tx;
    for (let j = 0; j < headers.length; j++) {
      addText(cx + txtH * 0.4, tblY - rowH * 0.68, headers[j], txtH * 0.75, 'TEXTOS');
      cx += colW[j];
    }
    for (let ir = 0; ir < bom.length; ir++) {
      const row = bom[ir];
      const yt = tblY - (ir + 1) * rowH - rowH * 0.68;
      const vals = [String(row.item).padStart(2, '0'), row.name, String(row.qtd), row.comp.toFixed(1), row.larg.toFixed(1), row.esp.toFixed(0), row.mat];
      cx = tx;
      for (let j = 0; j < vals.length; j++) {
        addText(cx + txtH * 0.4, yt, vals[j], txtH * 0.68, 'TEXTOS');
        cx += colW[j];
      }
    }

    const cbLines = [];
    const tituloMarc = comp.nomeFantasia || comp.razaoSocial || 'MARCENARIA';
    cbLines.push(`${tituloMarc.toUpperCase()} — DETALHAMENTO TECNICO / ORCAMENTO`);
    if (comp.razaoSocial && comp.razaoSocial !== comp.nomeFantasia) cbLines.push(`RAZAO SOCIAL: ${comp.razaoSocial}`);
    if (comp.cnpj) cbLines.push(`CNPJ: ${comp.cnpj}`);
    const endFull = formatCompanyAddress(comp);
    if (endFull) cbLines.push(`ENDERECO: ${endFull}`);
    const contacts = formatCompanyContacts(comp);
    if (contacts) cbLines.push(contacts);
    cbLines.push(`CLIENTE: ${clientName}${svcNum ? `  |  SERVICO CORTECLOUD: #${svcNum}` : ''}`);
    cbLines.push(`AMBIENTE / MOVEL: ${mod.ambiente} — ${mod.titulo}`);
    cbLines.push(`DIMENSOES GERAIS: ${fmtNum(W)} (L) x ${fmtNum(H)} (A) x ${fmtNum(D)} (P) mm`);
    cbLines.push(`TOTAL DE PECAS: ${bom.reduce((a, r) => a + r.qtd, 0)} un. | UNIDADE: mm | ESCALA 1:1 | DATA: ${dataGen}`);

    const cbX = tx + tw + gapX * 0.45;
    const cbW = Math.max(1900, txtH * 78);
    const cbH = Math.max(cbLines.length * txtH * 2.15 + txtH * 2.5, nr * rowH);
    const cbY = tblY - cbH;
    addRect(cbX, cbY, cbX + cbW, cbY + cbH, 'CARIMBO');
    let cy = cbY + cbH - txtH * 2.0;
    for (const cbl of cbLines) {
      addText(cbX + txtH, cy, cbl, txtH * 0.82, 'TEXTOS');
      cy -= txtH * 2.1;
    }

    const layerDefs = [
      ['0', 7, 'CONTINUOUS'],
      ['CAIXARIA', 7, 'CONTINUOUS'],
      ['PORTAS', 30, 'CONTINUOUS'],
      ['GAVETAS', 40, 'CONTINUOUS'],
      ['PRATELEIRAS', 3, 'CONTINUOUS'],
      ['FUNDO', 8, 'CONTINUOUS'],
      ['LINHA_OCULTA', 9, 'DASHED'],
      ['ABERTURA_PORTA', 4, 'DASHED'],
      ['COTAS', 1, 'CONTINUOUS'],
      ['TEXTOS', 7, 'CONTINUOUS'],
      ['CARIMBO', 7, 'CONTINUOUS']
    ];

    const dxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1009',
      '9', '$INSUNITS', '70', '4',
      '9', '$MEASUREMENT', '70', '1',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'TABLES',
      '0', 'TABLE', '2', 'LTYPE', '70', '2',
      '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
      '0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed _ _ _', '72', '65', '73', '2', '40', '20.0', '49', '12.0', '49', '-8.0',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LAYER', '70', String(layerDefs.length),
      ...layerDefs.flatMap(([nm, col, lt]) => ['0', 'LAYER', '2', nm, '70', '0', '62', String(col), '6', lt]),
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'STYLE', '70', '1',
      '0', 'STYLE', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '20.0', '3', 'txt', '4', '',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...ent,
      '0', 'ENDSEC',
      '0', 'EOF'
    ];
    return dxf.join('\r\n') + '\r\n';
  }

  /* ==========================================================================
   * 5. WRITER PDF 1.4 VETORIAL PURO (A3 PAISAGEM 1190.55 x 841.89 pt)
   * ========================================================================== */
  const WINANSI_MAP = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
    0x017E: 0x9E, 0x0178: 0x9F
  };

  function pdfEscape(str) {
    let out = '';
    const s = String(str == null ? '' : str);
    for (let i = 0; i < s.length; i++) {
      let code = s.charCodeAt(i);
      if (WINANSI_MAP[code] !== undefined) code = WINANSI_MAP[code];
      if (code > 255) code = 0x2D;
      if (code === 0x5C) out += '\\\\';
      else if (code === 0x28) out += '\\(';
      else if (code === 0x29) out += '\\)';
      else if (code < 32 || code > 126) out += '\\' + code.toString(8).padStart(3, '0');
      else out += String.fromCharCode(code);
    }
    return out;
  }

  function approxTextWidth(str, fontSize, bold) {
    const s = String(str || '');
    let w = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ('ilI.,;:\'!| '.includes(ch)) w += 0.28;
      else if ('fjr t()[]'.includes(ch)) w += 0.34;
      else if ('mwMW@'.includes(ch)) w += 0.82;
      else if (ch >= 'A' && ch <= 'Z') w += 0.67;
      else w += 0.54;
    }
    return w * fontSize * (bold ? 1.04 : 1.0);
  }

  class VectorPDFPage {
    constructor(w = 1190.55, h = 841.89) {
      this.w = w;
      this.h = h;
      this.ops = [];
    }
    rgbCmd(hex, stroke) {
      const [r, g, b] = hexToRgb01(hex);
      return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} ${stroke ? 'RG' : 'rg'}`;
    }
    line(x0, y0, x1, y1, color = '#1A202C', lw = 0.7, dash = null) {
      this.ops.push('q');
      this.ops.push(`${lw.toFixed(2)} w ${this.rgbCmd(color, true)}`);
      if (dash) this.ops.push(`[${dash.join(' ')}] 0 d`);
      this.ops.push(`${x0.toFixed(2)} ${y0.toFixed(2)} m ${x1.toFixed(2)} ${y1.toFixed(2)} l S`);
      this.ops.push('Q');
    }
    rect(x, y, w, h, fillHex = null, strokeHex = '#1A202C', lw = 0.7, dash = null, hatch = false) {
      if (w <= 0 || h <= 0) return;
      this.ops.push('q');
      if (fillHex) this.ops.push(this.rgbCmd(fillHex, false));
      if (strokeHex) {
        this.ops.push(`${lw.toFixed(2)} w ${this.rgbCmd(strokeHex, true)}`);
        if (dash) this.ops.push(`[${dash.join(' ')}] 0 d`);
      }
      const op = fillHex && strokeHex ? 'B' : (fillHex ? 'f' : 'S');
      this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
      if (hatch) {
        this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re W n`);
        this.ops.push(`0.35 w ${this.rgbCmd('#4A5568', true)}`);
        const step = 5.5;
        for (let t = -h; t < w + h; t += step) {
          this.ops.push(`${(x + t).toFixed(2)} ${y.toFixed(2)} m ${(x + t + h).toFixed(2)} ${(y + h).toFixed(2)} l S`);
        }
      }
      this.ops.push('Q');
    }
    polygon(pts, fillHex, strokeHex = null, lw = 0.3) {
      if (!pts || pts.length < 3) return;
      this.ops.push('q');
      if (fillHex) this.ops.push(this.rgbCmd(fillHex, false));
      if (strokeHex) this.ops.push(`${lw.toFixed(2)} w ${this.rgbCmd(strokeHex, true)}`);
      let path = `${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)} m`;
      for (let i = 1; i < pts.length; i++) {
        path += ` ${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)} l`;
      }
      path += ' h ' + (fillHex && strokeHex ? 'B' : (fillHex ? 'f' : 'S'));
      this.ops.push(path);
      this.ops.push('Q');
    }
    circle(cx, cy, r, fillHex) {
      const k = 0.55228475 * r;
      this.ops.push('q');
      this.ops.push(this.rgbCmd(fillHex, false));
      this.ops.push(
        `${(cx + r).toFixed(2)} ${cy.toFixed(2)} m ` +
        `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c ` +
        `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c ` +
        `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c ` +
        `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c f`
      );
      this.ops.push('Q');
    }
    text(x, y, str, size = 8, bold = false, color = COLOR_TEXT, align = 'left', rotate90 = false) {
      const s = String(str == null ? '' : str);
      if (!s) return;
      const w = approxTextWidth(s, size, bold);
      let tx = x, ty = y;
      if (!rotate90) {
        if (align === 'center') tx -= w * 0.5;
        else if (align === 'right') tx -= w;
      } else {
        if (align === 'center') ty -= w * 0.5;
        else if (align === 'right') ty -= w;
      }
      this.ops.push('q');
      this.ops.push('BT');
      this.ops.push(`/${bold ? 'F2' : 'F1'} ${size.toFixed(2)} Tf`);
      this.ops.push(this.rgbCmd(color, false));
      if (rotate90) {
        this.ops.push(`0 1 -1 0 ${tx.toFixed(2)} ${ty.toFixed(2)} Tm`);
      } else {
        this.ops.push(`1 0 0 1 ${tx.toFixed(2)} ${ty.toFixed(2)} Tm`);
      }
      this.ops.push(`(${pdfEscape(s)}) Tj`);
      this.ops.push('ET');
      this.ops.push('Q');
    }
    getStream() { return this.ops.join('\n'); }
  }

  function assemblePDFBytes(pages) {
    const objs = [];
    const addObj = (body) => { objs.push(body); return objs.length; };
    const fontF1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fontF2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesObjNum = addObj('');
    const pageObjNums = [];

    for (const pg of pages) {
      const stream = pg.getStream();
      const contentNum = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pNum = addObj(
        `<< /Type /Page /Parent ${pagesObjNum} 0 R /MediaBox [0 0 ${pg.w.toFixed(2)} ${pg.h.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontF1} 0 R /F2 ${fontF2} 0 R >> >> /Contents ${contentNum} 0 R >>`
      );
      pageObjNums.push(pNum);
    }
    objs[pagesObjNum - 1] = `<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`;
    const catalogNum = addObj(`<< /Type /Catalog /Pages ${pagesObjNum} 0 R >>`);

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
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    chunks.push(xref);

    const fullStr = chunks.join('');
    const bytes = new Uint8Array(fullStr.length);
    for (let i = 0; i < fullStr.length; i++) bytes[i] = fullStr.charCodeAt(i) & 0xFF;
    return bytes;
  }

  /* ==========================================================================
   * 6. LAYOUT DAS PRANCHAS A3 PAISAGEM (PÁGINA 1 E PÁGINA 2 POR MÓDULO)
   * ========================================================================== */
  function createViewport(box, dataX0, dataY0, dataX1, dataY1) {
    let x0 = dataX0, x1 = dataX1, y0 = dataY0, y1 = dataY1;
    const dx = Math.max(1, x1 - x0);
    const dy = Math.max(1, y1 - y0);
    if (dx > 5.5 * dy) {
      const ex = (dx / 5.5 - dy) * 0.5; y0 -= ex; y1 += ex;
    } else if (dy > 4.2 * dx) {
      const ex = (dy / 4.2 - dx) * 0.5; x0 -= ex; x1 += ex;
    }
    const scale = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
    const drawW = (x1 - x0) * scale;
    const drawH = (y1 - y0) * scale;
    const offX = box.x + (box.w - drawW) * 0.5 - x0 * scale;
    const offY = box.y + (box.h - drawH) * 0.5 - y0 * scale;
    return {
      s: scale,
      px: (x) => offX + x * scale,
      py: (y) => offY + y * scale,
      sw: (w) => w * scale,
      sh: (h) => h * scale
    };
  }

  function drawViewTitle(pg, box, title, subtitle) {
    const yt = box.y + box.h + 8;
    pg.text(box.x, yt, title, 8.8, true, COLOR_NAVY, 'left');
    if (subtitle) pg.text(box.x + box.w, yt, subtitle, 6.7, false, COLOR_SLATE, 'right');
  }

  function drawDimH(pg, vp, x0, x1, yObj, yLine, label, fs = 6.5) {
    if (Math.abs(x1 - x0) < 0.5) return;
    const px0 = vp.px(x0), px1 = vp.px(x1), pyO = vp.py(yObj), pyL = vp.py(yLine);
    const sign = pyL >= pyO ? 1 : -1;
    pg.line(px0, pyO + sign * 2, px0, pyL + sign * 4, COLOR_DIM, 0.5);
    pg.line(px1, pyO + sign * 2, px1, pyL + sign * 4, COLOR_DIM, 0.5);
    pg.line(px0, pyL, px1, pyL, COLOR_DIM, 0.65);
    const arr = 2.8;
    pg.line(px0, pyL, px0 + arr, pyL + arr * 0.55, COLOR_DIM, 0.6);
    pg.line(px0, pyL, px0 + arr, pyL - arr * 0.55, COLOR_DIM, 0.6);
    pg.line(px1, pyL, px1 - arr, pyL + arr * 0.55, COLOR_DIM, 0.6);
    pg.line(px1, pyL, px1 - arr, pyL - arr * 0.55, COLOR_DIM, 0.6);
    const txt = label != null ? label : fmtNum(Math.abs(x1 - x0));
    pg.text(0.5 * (px0 + px1), pyL + (sign > 0 ? 3.0 : -(fs + 2.0)), txt, fs, true, COLOR_TEXT, 'center');
  }

  function drawDimV(pg, vp, y0, y1, xObj, xLine, label, fs = 6.5) {
    if (Math.abs(y1 - y0) < 0.5) return;
    const py0 = vp.py(y0), py1 = vp.py(y1), pxO = vp.px(xObj), pxL = vp.px(xLine);
    const sign = pxL >= pxO ? 1 : -1;
    pg.line(pxO + sign * 2, py0, pxL + sign * 4, py0, COLOR_DIM, 0.5);
    pg.line(pxO + sign * 2, py1, pxL + sign * 4, py1, COLOR_DIM, 0.5);
    pg.line(pxL, py0, pxL, py1, COLOR_DIM, 0.65);
    const arr = 2.8;
    pg.line(pxL, py0, pxL + arr * 0.55, py0 + arr, COLOR_DIM, 0.6);
    pg.line(pxL, py0, pxL - arr * 0.55, py0 + arr, COLOR_DIM, 0.6);
    pg.line(pxL, py1, pxL + arr * 0.55, py1 - arr, COLOR_DIM, 0.6);
    pg.line(pxL, py1, pxL - arr * 0.55, py1 - arr, COLOR_DIM, 0.6);
    const txt = label != null ? label : fmtNum(Math.abs(y1 - y0));
    pg.text(pxL + (sign > 0 ? fs + 1.5 : -3.0), 0.5 * (py0 + py1), txt, fs, true, COLOR_TEXT, 'center', true);
  }

  function drawIsoIntoBox(pg, box, partsSubset, maxDim) {
    const { quads, segs } = buildIsoScene(partsSubset, maxDim);
    if (quads.length === 0) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of quads) {
      for (const pt of q.pts) {
        if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0];
        if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1];
      }
    }
    const padX = (x1 - x0) * 0.08, padY = (y1 - y0) * 0.08;
    const vp = createViewport(box, x0 - padX, y0 - padY, x1 + padX, y1 + padY);
    for (const q of quads) {
      pg.polygon(q.pts.map(pt => [vp.px(pt[0]), vp.py(pt[1])]), q.col, q.col, 0.15);
    }
    for (const [p0, p1] of segs) {
      pg.line(vp.px(p0[0]), vp.py(p0[1]), vp.px(p1[0]), vp.py(p1[1]), COLOR_TEXT, 0.6);
    }
  }

  function drawPageChrome(pg, mod, pageNum, totalPages, comp, serviceInfo) {
    const PW = pg.w, PH = pg.h;
    const dataGen = serviceInfo.date || formatDateBR();
    const svcNum = serviceInfo.serviceNumber || '';
    const clientName = serviceInfo.clientName || 'Cliente';
    const marca = (comp.nomeFantasia || comp.razaoSocial || 'MARCENARIA').toUpperCase();

    pg.rect(14, 15, PW - 28, PH - 30, null, COLOR_NAVY, 1.2);
    pg.rect(19, 19, PW - 38, PH - 38, null, COLOR_SLATE, 0.45);

    pg.rect(19, PH - 59, PW - 38, 40, COLOR_NAVY, null);
    pg.text(33, PH - 35, `${marca}  |  DETALHAMENTO TÉCNICO DE MARCENARIA`, 11.2, true, '#FFFFFF', 'left');
    const svcTxt = svcNum ? `   •   Serviço: #${svcNum}` : '';
    pg.text(33, PH - 51,
      `Cliente: ${clientName}${svcTxt}   •   Ambiente: ${mod.ambiente}   •   Móvel: ${mod.titulo} (${fmtNum(mod.dims.W)} × ${fmtNum(mod.dims.H)} × ${fmtNum(mod.dims.D)} mm)`,
      8.1, false, '#CBD5E0', 'left');
    pg.text(PW - 33, PH - 35, `MÓDULO ${mod.num} — FOLHA ${pageNum}/${totalPages}   |   UNID: mm`, 8.8, true, '#FFFFFF', 'right');
    pg.text(PW - 33, PH - 51, `Data: ${dataGen}`, 8.0, false, '#CBD5E0', 'right');

    pg.rect(19, 19, PW - 38, 19, COLOR_FOOTER_BG, null);
    pg.line(19, 38, PW - 19, 38, COLOR_BORDER, 0.5);
    const footerParts = [];
    if (comp.nomeFantasia || comp.razaoSocial) footerParts.push(comp.nomeFantasia || comp.razaoSocial);
    if (comp.cnpj) footerParts.push(`CNPJ: ${comp.cnpj}`);
    const contacts = formatCompanyContacts(comp);
    if (contacts) footerParts.push(contacts);
    pg.text(33, 25.5, footerParts.join('   •   ') || 'Detalhamento Técnico de Marcenaria', 7.3, true, COLOR_NAVY, 'left');
    pg.text(PW - 33, 25.5, `Gerado em: ${dataGen}${svcNum ? `  |  Serviço #${svcNum}` : ''}`, 7.3, true, COLOR_SLATE, 'right');
  }

  function renderModulePDFPages(mod, bom, company, serviceInfo = {}) {
    const comp = normalizeCompany(company);
    const parts = mod.parts;
    const { W, H, D, yMin } = mod.dims;
    const yShift = -yMin;
    const hasFront = parts.some(p => p.cat === 'porta' || p.cat === 'gaveta_frente');
    const hwLines = summarizeHardware(parts);
    const dataGen = serviceInfo.date || formatDateBR();
    const svcNum = serviceInfo.serviceNumber || '';
    const clientName = serviceInfo.clientName || 'Cliente';

    const matMap = new Map();
    for (const it of bom) {
      if (!matMap.has(it.mat)) matMap.set(it.mat, { label: it.mat, hex: it.hex, qtd: 0, area: 0 });
      const m = matMap.get(it.mat);
      m.qtd += it.qtd;
      m.area += (it.comp * it.larg / 1e6) * it.qtd;
    }
    const matList = Array.from(matMap.values()).sort((a, b) => b.area - a.area);

    // ===================== PÁGINA 1 =====================
    const p1 = new VectorPDFPage();
    drawPageChrome(p1, mod, 1, 2, comp, serviceInfo);

    const refF = Math.max(W, H, 200);
    const off1F = Math.max(18, refF * 0.055);
    const off2F = off1F * 2.15;

    const sortBackToFrontY = (list) => list.slice().sort((a, b) => {
      const aFlat = (a.du > 50 && a.dz > 50) ? 0 : 1;
      const bFlat = (b.du > 50 && b.dz > 50) ? 0 : 1;
      const dyDiff = (b.y0 + b.y1) - (a.y0 + a.y1);
      if (Math.abs(dyDiff) > 25) return dyDiff;
      return aFlat - bFlat;
    });

    const frontOccluders = parts.filter(p => p.cat === 'porta' || p.cat === 'gaveta_frente');

    // 1A. Vista Frontal Completa
    const boxFF = { x: 42, y: 422, w: 398, h: 324 };
    drawViewTitle(p1, boxFF, hasFront ? 'VISTA FRONTAL (COMPLETA)' : 'VISTA FRONTAL', hasFront ? 'Dimensões externas e aberturas' : 'Dimensões externas');
    const vpFF = createViewport(boxFF, -off2F * 1.8, -off1F * 1.3, W + off1F * 1.1, H + off2F * 1.8);
    const ffBgParts = sortBackToFrontY(parts.filter(p => {
      if (p.cat === 'porta' || p.cat === 'gaveta_frente') return false;
      if (['gaveta_corpo', 'prateleira', 'fundo', 'travessa'].includes(p.cat) && isPartCoveredInUZ(p, frontOccluders)) {
        return false;
      }
      return true;
    }));
    for (const p of ffBgParts) {
      p1.rect(vpFF.px(p.u0), vpFF.py(p.z0), vpFF.sw(p.du), vpFF.sh(p.dz), p.mtlHex, COLOR_TEXT, 0.65);
    }
    for (const p of frontOccluders) {
      p1.rect(vpFF.px(p.u0), vpFF.py(p.z0), vpFF.sw(p.du), vpFF.sh(p.dz), p.mtlHex, COLOR_TEXT, 0.8);
      if (p.cat === 'porta') {
        const uc = 0.5 * (p.u0 + p.u1), zc = 0.5 * (p.z0 + p.z1);
        if (p.hingeSide === 'T') {
          p1.line(vpFF.px(p.u0), vpFF.py(p.z1), vpFF.px(uc), vpFF.py(p.z0), COLOR_SLATE, 0.7, [3, 2.5]);
          p1.line(vpFF.px(uc), vpFF.py(p.z0), vpFF.px(p.u1), vpFF.py(p.z1), COLOR_SLATE, 0.7, [3, 2.5]);
          const hz = p.z1 - Math.min(22, p.dz * 0.15);
          for (const hu of (p.hingeUs && p.hingeUs.length ? p.hingeUs : [p.u0 + 80, p.u1 - 80])) {
            p1.circle(vpFF.px(hu), vpFF.py(hz), 1.8, COLOR_HINGE);
          }
        } else if (p.hingeSide === 'B') {
          p1.line(vpFF.px(p.u0), vpFF.py(p.z0), vpFF.px(uc), vpFF.py(p.z1), COLOR_SLATE, 0.7, [3, 2.5]);
          p1.line(vpFF.px(uc), vpFF.py(p.z1), vpFF.px(p.u1), vpFF.py(p.z0), COLOR_SLATE, 0.7, [3, 2.5]);
          const hz = p.z0 + Math.min(22, p.dz * 0.15);
          for (const hu of (p.hingeUs && p.hingeUs.length ? p.hingeUs : [p.u0 + 80, p.u1 - 80])) {
            p1.circle(vpFF.px(hu), vpFF.py(hz), 1.8, COLOR_HINGE);
          }
        } else {
          if (p.hingeSide === 'L') {
            p1.line(vpFF.px(p.u0), vpFF.py(p.z0), vpFF.px(p.u1), vpFF.py(zc), COLOR_SLATE, 0.7, [3, 2.5]);
            p1.line(vpFF.px(p.u1), vpFF.py(zc), vpFF.px(p.u0), vpFF.py(p.z1), COLOR_SLATE, 0.7, [3, 2.5]);
          } else {
            p1.line(vpFF.px(p.u1), vpFF.py(p.z0), vpFF.px(p.u0), vpFF.py(zc), COLOR_SLATE, 0.7, [3, 2.5]);
            p1.line(vpFF.px(p.u0), vpFF.py(zc), vpFF.px(p.u1), vpFF.py(p.z1), COLOR_SLATE, 0.7, [3, 2.5]);
          }
          const hx = p.hingeSide === 'L' ? (p.u0 + Math.min(22, p.du * 0.15)) : (p.u1 - Math.min(22, p.du * 0.15));
          for (const hz of p.hingeZs) p1.circle(vpFF.px(hx), vpFF.py(hz), 1.8, COLOR_HINGE);
        }
      } else {
        const uc = 0.5 * (p.u0 + p.u1), zc = 0.5 * (p.z0 + p.z1), pw = Math.min(40, p.du * 0.25);
        p1.line(vpFF.px(uc - pw), vpFF.py(zc), vpFF.px(uc + pw), vpFF.py(zc), COLOR_SLATE, 1.1);
      }
    }
    drawDimH(p1, vpFF, 0, W, H, H + off2F, fmtNum(W));
    const portasS = parts.filter(p => p.cat === 'porta').sort((a, b) => a.u0 - b.u0);
    if (portasS.length > 1 && portasS.length <= 6) {
      portasS.forEach(pr => drawDimH(p1, vpFF, pr.u0, pr.u1, H, H + off1F, fmtNum(pr.du), 5.5));
    }
    drawDimV(p1, vpFF, 0, H, 0, -off2F, fmtNum(H));
    if (portasS.length && Math.abs(portasS[0].dz - H) > 2) {
      drawDimV(p1, vpFF, portasS[0].z0, portasS[0].z1, 0, -off1F, fmtNum(portasS[0].dz));
    }

    // 1B. Vista Frontal Interna
    const boxFI = { x: 470, y: 422, w: 398, h: 324 };
    drawViewTitle(p1, boxFI, hasFront ? 'VISTA FRONTAL INTERNA (SEM PORTAS/FRENTES)' : 'ESTRUTURA E DIMENSIONAMENTO',
      hasFront ? 'Vãos, divisórias, gavetas e prateleiras' : 'Detalhe construtivo dos componentes');
    const vpFI = createViewport(boxFI, -off1F * 1.1, -off1F * 1.2, W + off2F * 1.85, H + off2F * 1.8);
    if (hasFront) {
      for (const p of parts) {
        if (p.cat === 'travessa') {
          p1.rect(vpFI.px(p.u0), vpFI.py(p.z0), vpFI.sw(p.du), vpFI.sh(p.dz), null, '#718096', 0.55, [3, 2]);
        }
      }
      const fiBackSheets = sortBackToFrontY(parts.filter(p => p.cat === 'fundo' || p.cat === 'painel'));
      for (const p of fiBackSheets) {
        p1.rect(vpFI.px(p.u0), vpFI.py(p.z0), vpFI.sw(p.du), vpFI.sh(p.dz), p.mtlHex, p.cat === 'fundo' ? '#A0AEC0' : COLOR_TEXT, p.cat === 'fundo' ? 0.5 : 0.6);
      }
      const fiStruct = sortBackToFrontY(parts.filter(p => !['porta', 'gaveta_frente', 'travessa', 'fundo', 'painel'].includes(p.cat)));
      for (const p of fiStruct) {
        p1.rect(vpFI.px(p.u0), vpFI.py(p.z0), vpFI.sw(p.du), vpFI.sh(p.dz), p.mtlHex, COLOR_TEXT, 0.65);
      }
    } else {
      for (const p of sortBackToFrontY(parts)) {
        p1.rect(vpFI.px(p.u0), vpFI.py(p.z0), vpFI.sw(p.du), vpFI.sh(p.dz), p.mtlHex, COLOR_TEXT, 0.65);
      }
    }
    drawDimH(p1, vpFI, 0, W, H, H + off2F, fmtNum(W));
    const horizBoards = parts.filter(p => p.dz <= 40 && p.du >= W * 0.45);
    const minHorizZ0 = horizBoards.length ? Math.min(...horizBoards.map(p => p.z0)) : 0;
    if (minHorizZ0 >= 120) {
      drawDimV(p1, vpFI, 0, minHorizZ0, W, W + off1F, fmtNum(minHorizZ0), 5.8);
      drawDimV(p1, vpFI, 0, H, W, W + off2F, fmtNum(H));
    } else {
      drawDimV(p1, vpFI, 0, H, W, W + off1F, fmtNum(H));
    }

    // 1C. Corte Transversal A-A
    const boxSec = { x: 898, y: 422, w: 258, h: 324 };
    drawViewTitle(p1, boxSec, 'CORTE TRANSVERSAL A-A', 'Perfil lateral (mm)');
    const refS = Math.max(D, H, 200);
    const off1S = Math.max(18, refS * 0.06);
    const off2S = off1S * 2.0;
    const vpSec = createViewport(boxSec, -off1S * 1.5, -off2S * 1.25, D + off2S * 1.6, H + off2S * 1.5);
    const seenProf = new Set();
    // Desenha laterais vistas em elevação ao fundo primeiro (sem hachura), e peças efetivamente seccionadas pelo plano A-A por cima (com hachura)
    const secParts = parts.filter(p => p.cat !== 'divisoria' && p.cat !== 'ripado').slice().sort((a, b) => {
      const aCut = a.du > 45 ? 1 : 0;
      const bCut = b.du > 45 ? 1 : 0;
      if (aCut !== bCut) return aCut - bCut;
      return (b.dy * b.dz) - (a.dy * a.dz);
    });
    for (const p of secParts) {
      const isCutByAA = p.du > 45;
      const key = `${p.cat}|${isCutByAA ? 'C' : 'E'}|${p.y0}|${p.y1}|${p.z0}|${p.z1}`;
      if (seenProf.has(key)) continue;
      seenProf.add(key);
      const doHatch = isCutByAA && ['tamponamento', 'caixa', 'travessa', 'estrutura', 'prateleira', 'painel'].includes(p.cat);
      const lw = isCutByAA ? 0.72 : 0.48;
      p1.rect(vpSec.px(p.y0 + yShift), vpSec.py(p.z0), vpSec.sw(p.dy), vpSec.sh(p.dz), p.mtlHex, COLOR_TEXT, lw, null, doHatch);
    }
    const r0 = parts.find(p => p.cat === 'ripado');
    if (r0) p1.rect(vpSec.px(r0.y0 + yShift), vpSec.py(r0.z0), vpSec.sw(r0.dy), vpSec.sh(r0.dz), r0.mtlHex, COLOR_TEXT, 0.7);
    if (D < H * 0.45) {
      p1.text(vpSec.px(-off1S * 0.3), vpSec.py(-off1S * 1.2), 'FRENTE', 6.0, true, COLOR_NAVY, 'right');
      p1.text(vpSec.px(D + off1S * 0.3), vpSec.py(-off1S * 1.2), 'PAREDE', 6.0, true, COLOR_NAVY, 'left');
    } else {
      p1.text(vpSec.px(0), vpSec.py(-off1S * 1.35), 'FRENTE', 6.2, true, COLOR_NAVY, 'left');
      p1.text(vpSec.px(D), vpSec.py(-off1S * 1.35), 'PAREDE', 6.2, true, COLOR_NAVY, 'right');
    }
    drawDimH(p1, vpSec, 0, D, H, H + off1S, fmtNum(D));
    drawDimV(p1, vpSec, 0, H, D, D + off1S, fmtNum(H));

    // 1D. Vista Superior
    const boxTop = { x: 42, y: 58, w: 398, h: 300 };
    drawViewTitle(p1, boxTop, 'VISTA SUPERIOR (PLANTA / CORTE HORIZONTAL)', 'Largura e profundidade');
    const refT = Math.max(W, D, 200);
    const off1T = Math.max(18, refT * 0.055);
    const vpTop = createViewport(boxTop, -off1T * 2.1, -off1T * 1.2, W + off1T * 1.2, D + off1T * 2.0);
    const drawTopList = getTopPlanParts(parts, W, H);
    for (const p of drawTopList) {
      p1.rect(vpTop.px(p.u0), vpTop.py(p.y0 + yShift), vpTop.sw(p.du), vpTop.sh(p.dy), p.mtlHex, COLOR_TEXT, 0.65);
    }
    drawDimH(p1, vpTop, 0, W, D, D + off1T, fmtNum(W));
    drawDimV(p1, vpTop, 0, D, 0, -off1T, fmtNum(D));

    // 1E. Perspectiva Isométrica Completa
    const boxIso1 = { x: 470, y: 58, w: 380, h: 312 };
    drawViewTitle(p1, boxIso1, 'PERSPECTIVA ISOMÉTRICA — COMPLETA', 'Visualização volumétrica');
    drawIsoIntoBox(p1, boxIso1, parts, Math.max(W, H, D));

    // 1F. Carimbo Técnico Completo
    const cb = { x: 874, y: 52, w: 286, h: 328 };
    p1.rect(cb.x, cb.y, cb.w, cb.h, COLOR_LIGHT_BG, COLOR_NAVY, 1.1);
    p1.rect(cb.x, cb.y + cb.h - 28, cb.w, 28, COLOR_NAVY, null);
    p1.text(cb.x + cb.w * 0.5, cb.y + cb.h - 17.5, 'CARIMBO TÉCNICO', 9.2, true, '#FFFFFF', 'center');

    const cbRows = [];
    const marcLines = [];
    if (comp.nomeFantasia) marcLines.push(comp.nomeFantasia);
    if (comp.razaoSocial && comp.razaoSocial !== comp.nomeFantasia) marcLines.push(comp.razaoSocial);
    if (comp.cnpj) marcLines.push(`CNPJ: ${comp.cnpj}`);
    const endStr = formatCompanyAddress(comp);
    if (endStr) marcLines.push(endStr);
    const contStr = [comp.site, comp.instagram, comp.whatsapp ? `WhatsApp: ${comp.whatsapp}` : ''].filter(Boolean).join(' | ');
    if (contStr) marcLines.push(contStr);
    if (marcLines.length) cbRows.push(['MARCENARIA', marcLines]);

    cbRows.push(['CLIENTE / SERVIÇO CORTECLOUD', [`${clientName}${svcNum ? `  |  Serviço #${svcNum}` : ''}`]]);
    cbRows.push(['AMBIENTE / MÓVEL', [`${mod.ambiente} — ${mod.num} ${mod.titulo}`]]);
    cbRows.push(['DIMENSÕES (L × A × P)', [`${fmtNum(W)} × ${fmtNum(H)} × ${fmtNum(D)} mm`]]);
    cbRows.push(['MATERIAIS', matList.slice(0, 4).map(m => `• ${m.label}`)]);
    cbRows.push(['FERRAGENS PRINCIPAIS', hwLines.slice(0, 2)]);
    cbRows.push(['DATA / ESCALA / UNIDADE', [`${dataGen}  |  Indicada  |  Milímetros (mm)`]]);

    const wrapLine = (txt, maxChars) => {
      const words = String(txt || '').split(/\s+/);
      const out = [];
      let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > maxChars && cur) {
          out.push(cur); cur = w;
        } else {
          cur = cur ? `${cur} ${w}` : w;
        }
      }
      if (cur) out.push(cur);
      return out;
    };
    const expandedRows = cbRows.map(([lbl, arr]) => [lbl, arr.flatMap(l => wrapLine(l, 50))]);
    const totalLines = expandedRows.reduce((a, r) => a + r[1].length, 0);
    const availH = cb.h - 36;
    const rowBlockH = availH / (expandedRows.length * 1.15 + totalLines * 0.85);
    const fsVal = Math.max(5.5, Math.min(6.8, rowBlockH * 0.72));
    const fsLbl = Math.max(5.2, fsVal - 0.6);
    const lineH = fsVal * 1.28;
    const padBlock = Math.max(4, (availH - totalLines * lineH - expandedRows.length * (fsLbl + 2.5)) / expandedRows.length);

    let cy = cb.y + cb.h - 36;
    expandedRows.forEach(([lbl, lines], idx) => {
      p1.text(cb.x + 10, cy, lbl, fsLbl, true, COLOR_SLATE, 'left');
      cy -= (fsLbl + 2.2);
      for (const ln of lines) {
        p1.text(cb.x + 10, cy, ln, fsVal, true, COLOR_TEXT, 'left');
        cy -= lineH;
      }
      if (idx < expandedRows.length - 1) {
        p1.line(cb.x + 8, cy + lineH * 0.35 - padBlock * 0.4, cb.x + cb.w - 8, cy + lineH * 0.35 - padBlock * 0.4, COLOR_BORDER, 0.45);
      }
      cy -= padBlock;
    });

    // ===================== PÁGINA 2 =====================
    const p2 = new VectorPDFPage();
    drawPageChrome(p2, mod, 2, 2, comp, serviceInfo);

    // 2A. Perspectiva Isométrica Interna
    const boxIso2 = { x: 42, y: 422, w: 356, h: 326 };
    const openParts = hasFront ? parts.filter(p => p.cat !== 'porta' && p.cat !== 'gaveta_frente') : parts;
    drawViewTitle(p2, boxIso2, hasFront ? 'PERSPECTIVA ISOMÉTRICA — INTERNA' : 'PERSPECTIVA ISOMÉTRICA — DETALHE',
      hasFront ? 'Sem portas e frentes de gaveta' : 'Componentes construtivos');
    drawIsoIntoBox(p2, boxIso2, openParts, Math.max(W, H, D));

    // 2B. Vista Traseira
    const boxBk = { x: 432, y: 422, w: 368, h: 326 };
    drawViewTitle(p2, boxBk, 'VISTA TRASEIRA (FIXAÇÃO E ESTRUTURA)', 'Fundo e travessas de reforço');
    const vpBk = createViewport(boxBk, -off1F * 1.9, -off1F * 1.2, W + off1F * 1.1, H + off1F * 1.9);
    const backOccluders = parts.filter(p => p.cat === 'fundo' || p.cat === 'painel');
    // Ordena da frente para trás (menor Y primeiro, maior Y / parede por último) para que travessas traseiras fiquem visíveis sobre o fundo
    const bkParts = parts.filter(p => {
      if (['porta', 'gaveta_frente', 'gaveta_corpo', 'divisoria'].includes(p.cat)) return false;
      if (p.cat === 'prateleira' && isPartCoveredInUZ(p, backOccluders)) return false;
      return true;
    }).sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    for (const p of bkParts) {
      p2.rect(vpBk.px(W - p.u1), vpBk.py(p.z0), vpBk.sw(p.du), vpBk.sh(p.dz), p.mtlHex, COLOR_TEXT, 0.65);
    }
    drawDimH(p2, vpBk, 0, W, H, H + off1F, fmtNum(W));
    drawDimV(p2, vpBk, 0, H, 0, -off1F, fmtNum(H));

    // 2C. Materiais, Áreas e Ferragens
    const mb = { x: 832, y: 422, w: 328, h: 336 };
    p2.rect(mb.x, mb.y, mb.w, mb.h, COLOR_LIGHT_BG, COLOR_NAVY, 1.0);
    p2.rect(mb.x, mb.y + mb.h - 28, mb.w, 28, COLOR_NAVY, null);
    p2.text(mb.x + mb.w * 0.5, mb.y + mb.h - 17.5, 'MATERIAIS, ÁREAS E FERRAGENS', 8.4, true, '#FFFFFF', 'center');

    let my = mb.y + mb.h - 46;
    const stepM = Math.min(46, 175 / Math.max(1, matList.length));
    for (const mInfo of matList.slice(0, 4)) {
      p2.rect(mb.x + 12, my - 16, 22, 22, mInfo.hex, COLOR_TEXT, 0.75);
      p2.text(mb.x + 42, my - 1, mInfo.label, 7.2, true, COLOR_NAVY, 'left');
      p2.text(mb.x + 42, my - 12.5, `${mInfo.qtd} peça(s)  |  Área líquida: ${mInfo.area.toFixed(2)} m²`, 6.5, false, '#2D3748', 'left');
      my -= stepM;
    }
    const hwTopY = mb.y + 108;
    p2.line(mb.x + 10, hwTopY, mb.x + mb.w - 10, hwTopY, COLOR_BORDER, 0.7);
    p2.text(mb.x + 12, hwTopY - 14, 'FERRAGENS E ACABAMENTO:', 7.3, true, COLOR_NAVY, 'left');
    let hy = hwTopY - 28;
    for (const ln of hwLines) {
      p2.text(mb.x + 12, hy, `• ${ln}`, 6.4, false, '#2D3748', 'left');
      hy -= 12.5;
    }

    // 2D. Tabela Completa de Lista de Peças
    const tbl = { x: 42, y: 48, w: 1118, h: 344 };
    const totPcs = bom.reduce((a, r) => a + r.qtd, 0);
    const areaTot = matList.reduce((a, m) => a + m.area, 0);
    p2.text(tbl.x, tbl.y + tbl.h + 4, `LISTA DE PEÇAS DETALHADA (TOTAL: ${totPcs} PEÇAS)`, 9.0, true, COLOR_NAVY, 'left');
    p2.text(tbl.x + tbl.w, tbl.y + tbl.h + 4, `Área Líquida Total de Chapas: ${areaTot.toFixed(2)} m²`, 7.6, false, COLOR_SLATE, 'right');

    const colPct = [0.0, 0.04, 0.29, 0.335, 0.415, 0.495, 0.555, 0.795, 1.0];
    const colAlign = ['center', 'left', 'center', 'right', 'right', 'right', 'left', 'left'];
    const headers = ['ITEM', 'DESCRIÇÃO DA PEÇA', 'QTD', 'COMP. (mm)', 'LARG. (mm)', 'ESP.', 'MATERIAL / ACABAMENTO', 'OBSERVAÇÕES'];

    const nData = bom.length;
    const rowH = Math.min(18.5, tbl.h / (nData + 1));
    const fsTbl = nData <= 18 ? 6.7 : (nData <= 26 ? 5.9 : 5.1);

    const topY = tbl.y + tbl.h;
    p2.rect(tbl.x, topY - rowH, tbl.w, rowH, COLOR_NAVY, COLOR_NAVY, 0.6);
    for (let j = 0; j < headers.length; j++) {
      const c0 = tbl.x + colPct[j] * tbl.w, c1 = tbl.x + colPct[j + 1] * tbl.w;
      const xc = colAlign[j] === 'center' ? 0.5 * (c0 + c1) : (colAlign[j] === 'left' ? c0 + 5 : c1 - 5);
      p2.text(xc, topY - rowH * 0.68, headers[j], Math.min(6.9, fsTbl + 0.2), true, '#FFFFFF', colAlign[j]);
    }

    for (let i = 0; i < nData; i++) {
      const row = bom[i];
      const yr = topY - (i + 2) * rowH;
      const bg = i % 2 === 0 ? '#FFFFFF' : '#F1F5F9';
      p2.rect(tbl.x, yr, tbl.w, rowH, bg, COLOR_BORDER, 0.35);
      const vals = [
        String(row.item).padStart(2, '0'),
        row.name,
        String(row.qtd),
        row.comp.toFixed(1),
        row.larg.toFixed(1),
        `${row.esp.toFixed(0)} mm`,
        row.mat,
        row.obs
      ];
      for (let j = 0; j < vals.length; j++) {
        const c0 = tbl.x + colPct[j] * tbl.w, c1 = tbl.x + colPct[j + 1] * tbl.w;
        const xc = colAlign[j] === 'center' ? 0.5 * (c0 + c1) : (colAlign[j] === 'left' ? c0 + 5 : c1 - 5);
        p2.text(xc, yr + rowH * 0.32, vals[j], fsTbl, j === 0 || j === 2, COLOR_TEXT, colAlign[j]);
      }
    }
    const botY = topY - (nData + 1) * rowH;
    for (let j = 1; j < colPct.length - 1; j++) {
      const cx = tbl.x + colPct[j] * tbl.w;
      p2.line(cx, botY, cx, topY, COLOR_BORDER, 0.35);
    }
    p2.rect(tbl.x, botY, tbl.w, topY - botY, null, COLOR_NAVY, 0.8);

    return [p1, p2];
  }

  function generateModulePDF(mod, bom, company, serviceInfo = {}) {
    const pages = renderModulePDFPages(mod, bom, company, serviceInfo);
    return assemblePDFBytes(pages);
  }

  function generateConsolidatedPDF(modulesWithBom, company, serviceInfo = {}) {
    const allPages = [];
    for (let i = 0; i < modulesWithBom.length; i++) {
      const { mod, bom } = modulesWithBom[i];
      const modNumbered = { ...mod, num: String(i + 1).padStart(2, '0') };
      const pages = renderModulePDFPages(modNumbered, bom, company, serviceInfo);
      allPages.push(...pages);
    }
    return assemblePDFBytes(allPages);
  }

  const TechnicalDrawingGenerator = {
    formatDateBR,
    sanitizeFilename,
    formatCompanyAddress,
    formatCompanyContacts,
    normalizeCompany,
    parseMTL,
    parseOBJModule,
    buildBOM,
    summarizeHardware,
    extractHardwareItems,
    generateModuleDXF,
    generateModulePDF,
    generateConsolidatedPDF
  };

  if (typeof root !== 'undefined') root.TechnicalDrawingGenerator = TechnicalDrawingGenerator;
  if (typeof module !== 'undefined' && module.exports) module.exports = { TechnicalDrawingGenerator };
})(typeof window !== 'undefined' ? window : globalThis);
