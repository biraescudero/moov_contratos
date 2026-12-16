(function () {
  'use strict';

  const TDG = window.TechnicalDrawingGenerator;
  const SSE = window.SpreadsheetEngine;

  const STORAGE_COMPANY_KEY = 'moov_studio_company_v1';
  const STORAGE_CATALOG_KEY = 'moov_studio_price_catalog_v1';
  const STORAGE_BUDGET_KEY = 'moov_studio_budget_v1';

  const DEFAULT_COMPANY = {
    nomeFantasia: 'Moov Planejados',
    razaoSocial: 'Moov Planejados',
    cnpj: '',
    logradouro: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    uf: 'SP',
    cep: '',
    site: 'www.moovplanejados.com.br',
    instagram: '@moov_planejados',
    whatsapp: '11 9 8593.2900',
    email: ''
  };

  const state = {
    modules: [], // { id, name, selected, objText, mtlText, mod, bom }
    company: { ...DEFAULT_COMPANY },
    budget: {
      items: [],
      centralMateriaisExtra: 0,
      centralServicosExtra: 0,
      frete: 0,
      maoDeObra: 0,
      markupPct: 0,
      impostosPct: 0,
      descontoValor: 0,
      observacoes: ''
    },
    pendingXlsxSheets: null
  };

  /* ==========================================================================
   * HELPERS DE DOWNLOAD E PERSISTÊNCIA
   * ========================================================================== */
  function downloadBlob(bytesOrText, filename, mime) {
    const blob = bytesOrText instanceof Blob
      ? bytesOrText
      : new Blob([bytesOrText], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function getServiceInfo() {
    const dateStr = document.getElementById('globalDate').value.trim() || TDG.formatDateBR(new Date());
    return {
      clientName: document.getElementById('globalClientName').value.trim(),
      serviceNumber: document.getElementById('globalServiceNumber').value.trim(),
      dateStr,
      date: dateStr
    };
  }

  function formatDateForFilename(dateStr) {
    const s = String(dateStr || '').trim();
    const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return TDG.sanitizeFilename(s || TDG.formatDateBR(new Date()).replace(/\//g, '-'));
  }

  function buildExportTokens(srv, fallbackClient = 'Projeto') {
    const clientSlug = TDG.sanitizeFilename(srv.clientName || fallbackClient);
    const srvSlug = srv.serviceNumber ? `_${TDG.sanitizeFilename(srv.serviceNumber)}` : '';
    const dateSlug = formatDateForFilename(srv.dateStr);
    return { clientSlug, srvSlug, dateSlug };
  }

  function loadCompany() {
    try {
      const raw = localStorage.getItem(STORAGE_COMPANY_KEY);
      if (raw) state.company = { ...DEFAULT_COMPANY, ...JSON.parse(raw) };
    } catch (_) {}
    document.getElementById('compNomeFantasia').value = state.company.nomeFantasia || '';
    document.getElementById('compRazaoSocial').value = state.company.razaoSocial || '';
    document.getElementById('compCnpj').value = state.company.cnpj || '';
    document.getElementById('compSite').value = state.company.site || '';
    document.getElementById('compInstagram').value = state.company.instagram || '';
    document.getElementById('compWhatsapp').value = state.company.whatsapp || '';
    document.getElementById('compEmail').value = state.company.email || '';
    document.getElementById('compCep').value = state.company.cep || '';
    document.getElementById('compLogradouro').value = state.company.logradouro || '';
    document.getElementById('compNumero').value = state.company.numero || '';
    document.getElementById('compComplemento').value = state.company.complemento || '';
    document.getElementById('compBairro').value = state.company.bairro || '';
    document.getElementById('compCidade').value = state.company.cidade || '';
    document.getElementById('compUf').value = state.company.uf || '';
  }

  function saveCompanyFromForm() {
    state.company = TDG.normalizeCompany({
      nomeFantasia: document.getElementById('compNomeFantasia').value,
      razaoSocial: document.getElementById('compRazaoSocial').value,
      cnpj: document.getElementById('compCnpj').value,
      site: document.getElementById('compSite').value,
      instagram: document.getElementById('compInstagram').value,
      whatsapp: document.getElementById('compWhatsapp').value,
      email: document.getElementById('compEmail').value,
      cep: document.getElementById('compCep').value,
      logradouro: document.getElementById('compLogradouro').value,
      numero: document.getElementById('compNumero').value,
      complemento: document.getElementById('compComplemento').value,
      bairro: document.getElementById('compBairro').value,
      cidade: document.getElementById('compCidade').value,
      uf: document.getElementById('compUf').value
    });
    localStorage.setItem(STORAGE_COMPANY_KEY, JSON.stringify(state.company));
    const st = document.getElementById('companySaveStatus');
    st.textContent = 'Dados salvos com sucesso!';
    setTimeout(() => { st.textContent = ''; }, 3000);
  }

  function saveBudgetLocal() {
    try {
      localStorage.setItem(STORAGE_BUDGET_KEY, JSON.stringify(state.budget));
    } catch (_) {}
  }

  function loadBudgetLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_BUDGET_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          state.budget = { ...state.budget, ...parsed };
        }
      }
    } catch (_) {}
  }

  /* ==========================================================================
   * ABAS
   * ========================================================================== */
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
    });
  });

  /* ==========================================================================
   * ABA 1: IMPORTAR OBJ / ZIP -> GERAR PDF & DXF
   * ========================================================================== */
  function showObjProgress(msg) {
    const box = document.getElementById('objProgressBox');
    const txt = document.getElementById('objProgressText');
    if (!msg) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    txt.textContent = msg;
  }

  function baseNameNoExt(path) {
    const clean = String(path || '').split(/[/\\]/).pop();
    return clean.replace(/\.[^.]+$/, '');
  }

  async function handleObjZipFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    showObjProgress('Lendo arquivos...');

    const objMap = {};
    const mtlMap = {};

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        // Tenta extrair cliente/serviço do nome do ZIP
        const zipBase = baseNameNoExt(file.name);
        const srvMatch = zipBase.match(/\b(\d{5,})\b/);
        if (srvMatch && !document.getElementById('globalServiceNumber').value) {
          document.getElementById('globalServiceNumber').value = srvMatch[1];
        }
        const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
        const entries = Object.values(zip.files).filter(f => !f.dir);
        for (const entry of entries) {
          const el = entry.name.toLowerCase();
          if (el.endsWith('.obj')) {
            const key = baseNameNoExt(entry.name);
            objMap[key] = { name: key, text: await entry.async('string') };
          } else if (el.endsWith('.mtl')) {
            const key = baseNameNoExt(entry.name);
            mtlMap[key] = await entry.async('string');
          }
        }
      } else if (lower.endsWith('.obj')) {
        const key = baseNameNoExt(file.name);
        objMap[key] = { name: key, text: await file.text() };
      } else if (lower.endsWith('.mtl')) {
        const key = baseNameNoExt(file.name);
        mtlMap[key] = await file.text();
      }
    }

    const keys = Object.keys(objMap).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    let added = 0;
    for (const key of keys) {
      const objText = objMap[key].text;
      let mtlText = mtlMap[key] || '';
      if (!mtlText) {
        const mLib = objText.match(/^\s*mtllib\s+(.+?)\s*$/im);
        if (mLib) {
          const libKey = baseNameNoExt(mLib[1]);
          if (mtlMap[libKey]) mtlText = mtlMap[libKey];
        }
      }
      const mod = TDG.parseOBJModule(objText, mtlText, key);
      if (!mod) continue;
      const bom = TDG.buildBOM(mod.parts);
      const existingIdx = state.modules.findIndex(m => m.name === key);
      const entry = {
        id: `mod_${Date.now()}_${added}`,
        name: key,
        selected: true,
        objText: objMap[key].text,
        mtlText,
        mod,
        bom
      };
      if (existingIdx >= 0) state.modules[existingIdx] = entry;
      else state.modules.push(entry);
      added++;
    }

    showObjProgress('');
    renderObjModules();
  }

  function renderObjModules() {
    const has = state.modules.length > 0;
    document.getElementById('objToolbar').style.display = has ? 'flex' : 'none';
    document.getElementById('objModulesCard').style.display = has ? 'block' : 'none';
    document.getElementById('objModuleCount').textContent = String(state.modules.length);

    const tbody = document.getElementById('objModulesBody');
    tbody.textContent = '';

    state.modules.forEach((m, idx) => {
      const tr = document.createElement('tr');

      const tdChk = document.createElement('td');
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = m.selected;
      chk.addEventListener('change', () => { m.selected = chk.checked; });
      tdChk.appendChild(chk);

      const tdName = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = m.mod.title || m.name;
      tdName.appendChild(strong);

      const tdDim = document.createElement('td');
      tdDim.textContent = `${Math.round(m.mod.W)} × ${Math.round(m.mod.D)} × ${Math.round(m.mod.H)}`;

      const tdPecas = document.createElement('td');
      tdPecas.textContent = String(m.mod.parts.length);

      const tdMats = document.createElement('td');
      const mats = [...new Set(m.bom.map(b => b.mat))].slice(0, 3).join(', ');
      tdMats.textContent = mats || '—';

      const tdAct = document.createElement('td');
      const btnPdf = document.createElement('button');
      btnPdf.className = 'btn btn-sm btn-primary';
      btnPdf.textContent = 'PDF';
      btnPdf.style.marginRight = '6px';
      btnPdf.addEventListener('click', () => {
        const srv = getServiceInfo();
        const { clientSlug, dateSlug } = buildExportTokens(srv, 'Projeto');
        const pdfBytes = TDG.generateModulePDF(m.mod, m.bom, state.company, srv);
        const prefix = srv.serviceNumber ? `${TDG.sanitizeFilename(srv.serviceNumber)}_` : '';
        downloadBlob(pdfBytes, `${prefix}${clientSlug}_${TDG.sanitizeFilename(m.name)}_${dateSlug}.pdf`, 'application/pdf');
      });

      const btnDxf = document.createElement('button');
      btnDxf.className = 'btn btn-sm btn-outline';
      btnDxf.textContent = 'DXF';
      btnDxf.addEventListener('click', () => {
        const srv = getServiceInfo();
        const { clientSlug, dateSlug } = buildExportTokens(srv, 'Projeto');
        const dxfStr = TDG.generateModuleDXF(m.mod, m.bom, state.company, srv);
        const prefix = srv.serviceNumber ? `${TDG.sanitizeFilename(srv.serviceNumber)}_` : '';
        downloadBlob(dxfStr, `${prefix}${clientSlug}_${TDG.sanitizeFilename(m.name)}_${dateSlug}.dxf`, 'application/dxf');
      });

      tdAct.appendChild(btnPdf);
      tdAct.appendChild(btnDxf);

      tr.append(tdChk, tdName, tdDim, tdPecas, tdMats, tdAct);
      tbody.appendChild(tr);
    });
  }

  const dropzone = document.getElementById('objDropzone');
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleObjZipFiles(e.dataTransfer.files);
  });
  document.getElementById('objFileInput').addEventListener('change', (e) => {
    handleObjZipFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('btnClearObj').addEventListener('click', () => {
    state.modules = [];
    renderObjModules();
  });
  document.getElementById('chkAllObj').addEventListener('change', (e) => {
    state.modules.forEach(m => { m.selected = e.target.checked; });
    renderObjModules();
  });
  document.getElementById('btnSelectAllObj').addEventListener('click', () => {
    state.modules.forEach(m => { m.selected = true; });
    document.getElementById('chkAllObj').checked = true;
    renderObjModules();
  });
  document.getElementById('btnUnselectAllObj').addEventListener('click', () => {
    state.modules.forEach(m => { m.selected = false; });
    document.getElementById('chkAllObj').checked = false;
    renderObjModules();
  });

  document.getElementById('btnGenerateConsolidatedPDF').addEventListener('click', () => {
    const selected = state.modules.filter(m => m.selected);
    if (!selected.length) return alert('Selecione ao menos um módulo.');
    showObjProgress(`Gerando PDF consolidado (${selected.length} módulos)...`);
    setTimeout(() => {
      const srv = getServiceInfo();
      const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Projeto');
      const bytes = TDG.generateConsolidatedPDF(selected.map(m => ({ mod: m.mod, bom: m.bom })), state.company, srv);
      downloadBlob(bytes, `00_Projeto_Completo_${clientSlug}${srvSlug}_${dateSlug}.pdf`, 'application/pdf');
      showObjProgress('');
    }, 30);
  });

  document.getElementById('btnDownloadAllZip').addEventListener('click', async () => {
    const selected = state.modules.filter(m => m.selected);
    if (!selected.length) return alert('Selecione ao menos um módulo.');
    const fmt = document.getElementById('objExportFormat').value;
    const includeCons = document.getElementById('objIncludeConsolidated').checked;
    const srv = getServiceInfo();
    const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Projeto');
    const prefix = srv.serviceNumber ? `${TDG.sanitizeFilename(srv.serviceNumber)}_` : '';
    const zip = new window.JSZip();

    for (let i = 0; i < selected.length; i++) {
      const m = selected[i];
      showObjProgress(`Gerando ${i + 1}/${selected.length}: ${m.name}...`);
      await new Promise(r => setTimeout(r, 10));
      const base = `${prefix}${clientSlug}_${TDG.sanitizeFilename(m.name)}_${dateSlug}`;
      if (fmt === 'PDF_ONLY' || fmt === 'BOTH') {
        zip.file(`PDFs/${base}.pdf`, TDG.generateModulePDF(m.mod, m.bom, state.company, srv));
      }
      if (fmt === 'DXF_ONLY' || fmt === 'BOTH') {
        zip.file(`DXFs/${base}.dxf`, TDG.generateModuleDXF(m.mod, m.bom, state.company, srv));
      }
    }

    if (includeCons && (fmt === 'PDF_ONLY' || fmt === 'BOTH')) {
      showObjProgress('Montando PDF consolidado...');
      const consBytes = TDG.generateConsolidatedPDF(selected.map(m => ({ mod: m.mod, bom: m.bom })), state.company, srv);
      zip.file(`00_Projeto_Completo_${clientSlug}${srvSlug}_${dateSlug}.pdf`, consBytes);
    }

    showObjProgress('Compactando arquivo ZIP...');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const zipName = `Detalhamentos_${clientSlug}${srvSlug}_${dateSlug}.zip`;
    downloadBlob(blob, zipName, 'application/zip');
    showObjProgress('');
  });

  function importObjToCostTab() {
    const selected = state.modules.filter(m => m.selected);
    if (!selected.length) return alert('Carregue e selecione ao menos um módulo OBJ na Aba 1.');
    const extracted = SSE.extractItemsFromOBJModules(selected.map(m => ({ mod: m.mod, bom: m.bom })), TDG);
    state.budget.items.push(...extracted);
    applyCatalogToZeroPrices();
    saveBudgetLocal();
    renderCostTable();
    document.querySelector('.tab-btn[data-tab="tab-cost"]').click();
  }

  document.getElementById('btnSendObjToCost').addEventListener('click', importObjToCostTab);
  document.getElementById('btnImportFromObj').addEventListener('click', importObjToCostTab);

  /* ==========================================================================
   * ABA 2: PLANILHA DE MATERIAIS E CUSTOS
   * ========================================================================== */
  function applyCatalogToZeroPrices() {
    try {
      const cat = JSON.parse(localStorage.getItem(STORAGE_CATALOG_KEY) || '{}');
      state.budget.items.forEach(it => {
        const key = String(it.descricao || '').trim().toLowerCase();
        if ((!it.precoUnit || it.precoUnit === 0) && cat[key]) {
          it.precoUnit = cat[key].precoUnit;
          if (!it.fornecedor && cat[key].fornecedor) it.fornecedor = cat[key].fornecedor;
        }
      });
    } catch (_) {}
  }

  function renderCostSummary() {
    const calc = SSE.calculateBudget(state.budget);
    const bd = document.getElementById('categoryBreakdown');
    bd.textContent = '';

    SSE.CATEGORIES.forEach(c => {
      const v = calc.categoryTotals[c.id] || 0;
      if (v > 0) {
        const row = document.createElement('div');
        row.className = 'breakdown-row';
        const s1 = document.createElement('span');
        s1.textContent = c.short;
        const s2 = document.createElement('strong');
        s2.textContent = SSE.formatBRL(v);
        row.append(s1, s2);
        bd.appendChild(row);
      }
    });

    document.getElementById('lblCustoTotal').textContent = SSE.formatBRL(calc.custoTotal);
    document.getElementById('lblTotalGeral').textContent = SSE.formatBRL(calc.totalFinal);
  }

  function renderCostTable() {
    const tbody = document.getElementById('costItemsBody');
    tbody.textContent = '';
    document.getElementById('costItemCount').textContent = String(state.budget.items.length);

    state.budget.items.forEach((it, idx) => {
      const tr = document.createElement('tr');

      const tdIdx = document.createElement('td');
      tdIdx.textContent = String(idx + 1);

      const tdCat = document.createElement('td');
      const selCat = document.createElement('select');
      SSE.CATEGORIES.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.short;
        if (it.categoria === c.id) opt.selected = true;
        selCat.appendChild(opt);
      });
      selCat.addEventListener('change', () => { it.categoria = selCat.value; saveBudgetLocal(); renderCostSummary(); });
      tdCat.appendChild(selCat);

      const tdDesc = document.createElement('td');
      const inpDesc = document.createElement('input');
      inpDesc.type = 'text';
      inpDesc.value = it.descricao || '';
      inpDesc.addEventListener('input', () => { it.descricao = inpDesc.value; saveBudgetLocal(); });
      tdDesc.appendChild(inpDesc);

      const tdQtd = document.createElement('td');
      const inpQtd = document.createElement('input');
      inpQtd.type = 'number';
      inpQtd.step = '0.01';
      inpQtd.className = 'num-input';
      inpQtd.value = it.qtd ?? 1;

      const tdUn = document.createElement('td');
      const inpUn = document.createElement('input');
      inpUn.type = 'text';
      inpUn.value = it.unidade || 'un';
      inpUn.addEventListener('input', () => { it.unidade = inpUn.value; saveBudgetLocal(); });
      tdUn.appendChild(inpUn);

      const tdUnit = document.createElement('td');
      const inpUnit = document.createElement('input');
      inpUnit.type = 'number';
      inpUnit.step = '0.01';
      inpUnit.className = 'num-input';
      inpUnit.value = it.precoUnit ?? 0;

      const tdTot = document.createElement('td');
      tdTot.style.textAlign = 'right';
      tdTot.style.fontWeight = '600';
      const updateRowTotal = () => {
        const tot = (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0);
        tdTot.textContent = SSE.formatBRL(tot);
      };
      updateRowTotal();

      inpQtd.addEventListener('input', () => {
        it.qtd = parseFloat(inpQtd.value) || 0;
        updateRowTotal();
        saveBudgetLocal();
        renderCostSummary();
      });
      inpUnit.addEventListener('input', () => {
        it.precoUnit = parseFloat(inpUnit.value) || 0;
        updateRowTotal();
        saveBudgetLocal();
        renderCostSummary();
      });
      tdQtd.appendChild(inpQtd);
      tdUnit.appendChild(inpUnit);

      const tdForn = document.createElement('td');
      const inpForn = document.createElement('input');
      inpForn.type = 'text';
      inpForn.value = it.fornecedor || '';
      inpForn.addEventListener('input', () => { it.fornecedor = inpForn.value; saveBudgetLocal(); });
      tdForn.appendChild(inpForn);

      const tdDel = document.createElement('td');
      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-sm btn-outline';
      btnDel.textContent = '×';
      btnDel.title = 'Remover item';
      btnDel.addEventListener('click', () => {
        state.budget.items.splice(idx, 1);
        saveBudgetLocal();
        renderCostTable();
      });
      tdDel.appendChild(btnDel);

      tr.append(tdIdx, tdCat, tdDesc, tdQtd, tdUn, tdUnit, tdTot, tdForn, tdDel);
      tbody.appendChild(tr);
    });

    renderCostSummary();
  }

  function bindSummaryInput(id, field) {
    const el = document.getElementById(id);
    el.value = state.budget[field] || 0;
    el.addEventListener('input', () => {
      state.budget[field] = parseFloat(el.value) || 0;
      saveBudgetLocal();
      renderCostSummary();
    });
  }

  document.getElementById('costFileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xls')) {
      alert('Arquivos .xls antigos (binário) não são lidos diretamente no navegador. Abra no Excel, copie as linhas (Ctrl+C) e cole na caixa "Colar do Excel / Cortecloud" ao lado, ou salve como .xlsx / .csv.');
      return;
    }
    if (lower.endsWith('.xlsx')) {
      const parsed = await SSE.parseXLSX(await file.arrayBuffer(), window.JSZip);
      if (!parsed.sheets.length) return alert('Nenhuma aba encontrada no arquivo .xlsx.');
      if (parsed.sheets.length === 1) {
        const items = SSE.mapTableRowsToItems(parsed.sheets[0].rows);
        state.budget.items.push(...items);
        applyCatalogToZeroPrices();
        saveBudgetLocal();
        renderCostTable();
      } else {
        state.pendingXlsxSheets = parsed.sheets;
        const sel = document.getElementById('xlsxSheetSelect');
        sel.textContent = '';
        parsed.sheets.forEach((sh, i) => {
          const opt = document.createElement('option');
          opt.value = String(i);
          opt.textContent = `${sh.name} (${sh.rows.length} linhas)`;
          sel.appendChild(opt);
        });
        document.getElementById('xlsxSheetPicker').style.display = 'flex';
      }
    } else {
      const text = await file.text();
      const rows = SSE.parseDelimitedText(text);
      const items = SSE.mapTableRowsToItems(rows);
      state.budget.items.push(...items);
      applyCatalogToZeroPrices();
      saveBudgetLocal();
      renderCostTable();
    }
  });

  document.getElementById('btnApplyXlsxSheet').addEventListener('click', () => {
    if (!state.pendingXlsxSheets) return;
    const idx = parseInt(document.getElementById('xlsxSheetSelect').value, 10) || 0;
    const sh = state.pendingXlsxSheets[idx];
    if (sh) {
      const items = SSE.mapTableRowsToItems(sh.rows);
      state.budget.items.push(...items);
      applyCatalogToZeroPrices();
      saveBudgetLocal();
      renderCostTable();
    }
    document.getElementById('xlsxSheetPicker').style.display = 'none';
    state.pendingXlsxSheets = null;
  });

  document.getElementById('btnParsePasted').addEventListener('click', () => {
    const txt = document.getElementById('pasteTableInput').value;
    if (!txt.trim()) return alert('Cole os dados da tabela antes de importar.');
    const rows = SSE.parseDelimitedText(txt);
    const items = SSE.mapTableRowsToItems(rows);
    if (!items.length) return alert('Não foi possível identificar itens válidos no texto colado.');
    const mode = document.getElementById('pasteMode').value;
    if (mode === 'replace') state.budget.items = items;
    else state.budget.items.push(...items);
    applyCatalogToZeroPrices();
    saveBudgetLocal();
    renderCostTable();
    document.getElementById('pasteTableInput').value = '';
  });

  document.getElementById('btnAddCostItem').addEventListener('click', () => {
    state.budget.items.push({
      id: `manual_${Date.now()}`,
      categoria: 'ferragens',
      descricao: 'Novo item',
      qtd: 1,
      unidade: 'un',
      precoUnit: 0,
      fornecedor: ''
    });
    saveBudgetLocal();
    renderCostTable();
  });

  document.getElementById('btnClearCostItems').addEventListener('click', () => {
    if (!state.budget.items.length) return;
    state.budget.items = [];
    saveBudgetLocal();
    renderCostTable();
  });

  document.getElementById('btnSaveCatalog').addEventListener('click', () => {
    const cat = JSON.parse(localStorage.getItem(STORAGE_CATALOG_KEY) || '{}');
    let count = 0;
    state.budget.items.forEach(it => {
      const key = String(it.descricao || '').trim().toLowerCase();
      if (key && Number(it.precoUnit) > 0) {
        cat[key] = { precoUnit: Number(it.precoUnit), fornecedor: it.fornecedor || '' };
        count++;
      }
    });
    localStorage.setItem(STORAGE_CATALOG_KEY, JSON.stringify(cat));
    alert(`${count} preços salvos no catálogo local.`);
  });

  document.getElementById('btnApplyCatalog').addEventListener('click', () => {
    applyCatalogToZeroPrices();
    saveBudgetLocal();
    renderCostTable();
  });

  document.getElementById('btnExportCostPDF').addEventListener('click', () => {
    const srv = getServiceInfo();
    const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Orcamento');
    const pdfBytes = SSE.generateCostPDF(state.budget, state.company, srv);
    downloadBlob(pdfBytes, `Planilha_Materiais_Custos_${clientSlug}${srvSlug}_${dateSlug}.pdf`, 'application/pdf');
  });

  document.getElementById('btnExportCostXLSX').addEventListener('click', async () => {
    const srv = getServiceInfo();
    const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Orcamento');
    const xlsxBytes = await SSE.exportXLSX(state.budget, window.JSZip);
    downloadBlob(xlsxBytes, `Planilha_Materiais_Custos_${clientSlug}${srvSlug}_${dateSlug}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  document.getElementById('btnExportCostCSV').addEventListener('click', () => {
    const srv = getServiceInfo();
    const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Orcamento');
    const csv = SSE.exportCSV(state.budget);
    downloadBlob(csv, `Planilha_Materiais_Custos_${clientSlug}${srvSlug}_${dateSlug}.csv`, 'text/csv;charset=utf-8');
  });

  document.getElementById('btnSaveProjectJSON').addEventListener('click', () => {
    const srv = getServiceInfo();
    const { clientSlug, srvSlug, dateSlug } = buildExportTokens(srv, 'Orcamento');
    const payload = JSON.stringify({
      clientName: srv.clientName,
      date: srv.dateStr,
      exportedAt: new Date().toISOString(),
      serviceInfo: srv,
      budget: state.budget
    }, null, 2);
    downloadBlob(payload, `Projeto_Moov_${clientSlug}${srvSlug}_${dateSlug}.json`, 'application/json');
  });

  document.getElementById('projectJSONInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const data = JSON.parse(await file.text());
    const srv = data.serviceInfo || {};
    const loadedClient = srv.clientName || data.clientName || '';
    const loadedDate = srv.dateStr || srv.date || data.date || '';
    if (loadedClient) document.getElementById('globalClientName').value = loadedClient;
    if (srv.serviceNumber !== undefined) document.getElementById('globalServiceNumber').value = srv.serviceNumber || '';
    if (loadedDate) document.getElementById('globalDate').value = loadedDate;
    if (data.budget) {
      state.budget = { ...state.budget, ...data.budget };
      document.getElementById('inputCentralMat').value = state.budget.centralMateriaisExtra || 0;
      document.getElementById('inputCentralServ').value = state.budget.centralServicosExtra || 0;
      document.getElementById('inputFrete').value = state.budget.frete || 0;
      document.getElementById('inputMaoDeObra').value = state.budget.maoDeObra || 0;
      document.getElementById('inputMarkup').value = state.budget.markupPct || 0;
      document.getElementById('inputImpostos').value = state.budget.impostosPct || 0;
      document.getElementById('inputDesconto').value = state.budget.descontoValor || 0;
      document.getElementById('inputObservacoes').value = state.budget.observacoes || '';
      saveBudgetLocal();
      renderCostTable();
    }
  });

  /* ==========================================================================
   * ABA 3: DADOS DA MARCENARIA
   * ========================================================================== */
  document.getElementById('btnSaveCompany').addEventListener('click', saveCompanyFromForm);
  document.getElementById('btnExportCompanyJSON').addEventListener('click', () => {
    saveCompanyFromForm();
    const srv = getServiceInfo();
    const { dateSlug } = buildExportTokens(srv, 'Marcenaria');
    downloadBlob(JSON.stringify(state.company, null, 2), `Perfil_Marcenaria_Moov_${dateSlug}.json`, 'application/json');
  });
  document.getElementById('companyJSONInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const data = JSON.parse(await file.text());
    localStorage.setItem(STORAGE_COMPANY_KEY, JSON.stringify({ ...DEFAULT_COMPANY, ...data }));
    loadCompany();
  });

  /* ==========================================================================
   * INICIALIZAÇÃO
   * ========================================================================== */
  document.getElementById('globalDate').value = TDG.formatDateBR(new Date());
  loadCompany();
  loadBudgetLocal();
  bindSummaryInput('inputCentralMat', 'centralMateriaisExtra');
  bindSummaryInput('inputCentralServ', 'centralServicosExtra');
  bindSummaryInput('inputFrete', 'frete');
  bindSummaryInput('inputMaoDeObra', 'maoDeObra');
  bindSummaryInput('inputMarkup', 'markupPct');
  bindSummaryInput('inputImpostos', 'impostosPct');
  bindSummaryInput('inputDesconto', 'descontoValor');
  const elObservacoes = document.getElementById('inputObservacoes');
  elObservacoes.value = state.budget.observacoes || '';
  elObservacoes.addEventListener('input', () => {
    state.budget.observacoes = elObservacoes.value;
    saveBudgetLocal();
  });
  renderCostTable();
})();
