const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');

async function capture() {
  const dest = process.argv[2];
  await fs.mkdir(dest, {recursive:true});
  const browser = await chromium.launch({
    executablePath:process.env.MF_CHROME || undefined,
    args:process.platform === 'darwin' ? ['--single-process','--no-zygote','--disable-gpu','--disable-software-rasterizer'] : [],
  });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900},locale:'pt-BR',colorScheme:'light'});
    await page.goto(pathToFileURL(path.join(__dirname,'../index.html')).href);
    await page.evaluate(() => Promise.all([...document.images].filter(img => !img.closest('#ajuda')).map(img => img.decode())));
    const el = sel => page.locator(sel);
    async function shot(name, first, last=first) {
      const box = await page.evaluate(([first,last]) => {
        const a=document.querySelector(first).getBoundingClientRect();
        const b=document.querySelector(last).getBoundingClientRect();
        const x=Math.min(a.left,b.left)+scrollX, y=a.top+scrollY;
        return {x,y,width:Math.max(a.right,b.right)+scrollX-x,height:b.bottom+scrollY-y};
      },[first,last]);
      await page.screenshot({path:path.join(dest,name+'.jpg'),fullPage:true,clip:box,quality:94,animations:'disabled',caret:'hide'});
    }
    await shot('tutorial-logo','.shell','#busca-servico-painel');
    await el('#busca-servico').fill('limpeza de escritório');
    const suggestion=page.getByRole('button',{name:/Limpeza geral de prédio/});
    await suggestion.waitFor();
    await shot('tutorial-painel-0','#busca-servico-painel');
    await suggestion.click();
    await el('#consulta-submit').click();
    await el('#continuar-avancada').waitFor();
    await shot('tutorial-painel-1','#resultado-simples');
    const fast = el('#previa-rapida');
    await fast.locator('#regime').selectOption({label:'Lucro Presumido'});
    await fast.locator('#tomador').selectOption({label:'Pessoa jurídica privada'});
    await fast.locator('#contratacao').selectOption({label:'Serviço contratado por resultado'});
    await fast.locator('#valor-servico').fill('1000');
    const taxRows = fast.locator('#withholding-body tr');
    assert.equal(await taxRows.count(),6);
    for (const row of await taxRows.all()) await row.locator('select').selectOption('exempt');
    await taxRows.first().locator('select').selectOption('apply');
    await taxRows.first().locator('input').last().fill('5');
    assert.match(await fast.locator('#withholding-net').innerText(),/950,00/);
    await fast.locator('#valor-servico').fill('2000');
    assert.match(await fast.locator('#withholding-net').innerText(),/1.900,00/);
    await taxRows.first().locator('select').selectOption('pending');
    assert.equal(await fast.locator('#withholding-net').innerText(),'A confirmar');
    await fast.locator('#regime').selectOption({label:'Simples Nacional'});
    await fast.locator('#tomador').selectOption('');
    await fast.locator('#contratacao').selectOption('');
    await fast.locator('#valor-servico').fill('');
    await fast.locator('#completar-previa').click();
    await el('#servico').fill('Limpeza geral de escritório conforme contrato.');
    await shot('tutorial-painel-2','.service-fields');
    assert.equal(await el('#regime').inputValue(),'Simples Nacional');
    for(const id of ['prestador','local']) assert.equal(await el('#'+id).inputValue(),'Altamira/PA');
    await shot('tutorial-padroes','label[for=regime]','#local-help');
    await el('#regime').selectOption({label:'Lucro Presumido'});
    await el('#tomador').selectOption({label:'Pessoa jurídica privada'});
    await el('#contratacao').selectOption({label:'Serviço contratado por resultado'});
    await el('#valor-servico').fill('1500');
    await el('#consulta-submit').click();
    await el('#resultado-titulo').waitFor();
    const fiscalLabels = await el('#print-classificacao dt').allTextContents();
    assert.equal(fiscalLabels.length,7);
    assert.deepEqual(await el('#campos-fiscais-rapidos dt').allTextContents(),fiscalLabels);
    assert.ok((await el('#print-classificacao dd').allTextContents()).every(value=>value.trim()));
    const paper = el('#nota-tela');
    assert.ok(await paper.isVisible());
    assert.ok((await paper.innerText()).includes('Limpeza geral de escritório conforme contrato.'));
    assert.ok((await paper.innerText()).includes('1.500,00'));
    await shot('tutorial-painel-4','#resultado-titulo','#checklist-wrap tbody tr:first-child');
    await el('#pdf-complementos summary').click();
    await el('#pdf-tomador').fill('Cliente Exemplo');
    assert.equal(await paper.getByText('Cliente Exemplo',{exact:true}).count(),1);
    await shot('tutorial-painel-5','#pdf-complementos','#gerar-nota-pdf');
    await el('#modo-simples').click();
    await el('#busca-servico').fill('limpeza de escritório ');
    await suggestion.click();
    await el('#consulta-submit').click();
    assert.ok(await el('#resultado-simples').isVisible());
    await el('#busca-servico').fill('pintura');
    assert.equal(await el('#atividade').inputValue(),'');
    assert.ok(await el('#resultado-simples').isHidden());
    const contractExamples = [
      ['instalacao','4329-1/99','Instalação em obra por empreitada sem subposição NBS específica',['1.0106.90.00','1.0106.90.00'],0],
      ['vidracaria','4330-4/02','Vidraçaria em instalação de portas ou janelas em obra por empreitada',['1.0107.10.00','1.0107.50.00'],1],
      ['reforma','4330-4/05','Revestimento de pisos ou paredes em reforma de imóvel',['1.0107.40.00','1.0107.30.00','1.0105.40.00'],1],
    ];
    await page.setViewportSize({width:600,height:900});
    for (const [slug,cnae,service,codes,example] of contractExamples) {
      await el('#atividade').selectOption(cnae);
      await el('#enquadramento').selectOption({label:service});
      await el('#consulta-submit').click();
      assert.equal(await el('#nbs-scope').getAttribute('aria-invalid'),'true');
      for (const [index,code] of codes.entries()) {
        await el('#nbs-scope').selectOption(String(index));
        assert.ok(await el('#previa-rapida').isVisible());
        assert.ok((await el('#previa-rapida-dados').innerText()).includes(code));
        await el('#consulta-submit').click();
        assert.ok((await el('#resultado-simples-dados dd').allTextContents()).some(value => value.startsWith(code)));
        if (index === example) await el('#nbs-scope-box').screenshot({path:path.join(dest,'contrato-'+slug+'.jpg'),quality:96});
      }
      await el('#nbs-scope').selectOption('other');
      await el('#consulta-submit').click();
      assert.equal(await page.getByRole('button',{name:'Copiar NBS',exact:true}).count(),0);
    }
    await el('#importar-ctribmun summary').first().click();
    await el('#alt-mes').fill('2026-12');
    await el('#alt-csv').setInputFiles({name:'teste.csv',mimeType:'text/csv',buffer:Buffer.from('07.02.02.000|Obras|\r\n07.02.02.007|Especialização de teste|987\r\n07.05.01.000|Reforma|')});
    await el('#alt-ler').click();
    await el('#alt-review').waitFor();
    await el('#alt-confirmo').check();
    await el('#alt-aplicar').click();
    await page.reload();
    const imported = await page.evaluate(() => {
      $('pdf-competencia').value='2026-12';
      const entry=code=>Object.values(matrix).flat().find(row=>row.code===code);
      const found=municipalField(entry('070202')).code;
      const none=municipalField(entry('070501')).none;
      const absent=municipalField(entry('071002')).text;
      $('pdf-competencia').value='2027-01';
      const other=municipalField(entry('070202')).code;
      const ambiguous=altResult(readAltList('07.02.02.001|A|\n07.02.02.002|B|')['070202']);
      let rejected=false;
      try {readAltList('07.02.02.000|Obras|\nlinha truncada');} catch {rejected=true;}
      return {found,none,absent,other,ambiguous,rejected};
    });
    assert.equal(imported.found,'007');
    assert.equal(imported.none,true);
    assert.match(imported.absent,/ausente/);
    assert.equal(imported.other,undefined);
    assert.ok(!imported.ambiguous.code && imported.ambiguous.options.some(([code])=>code==='002'));
    assert.ok(imported.rejected);
    const rtcChecks = await page.evaluate(() => {
      let checked = 0;
      $('pdf-competencia').value='2026-12';
      for (const [cnae,entries] of Object.entries(matrix)) for (const [index,entry] of entries.entries()) {
        if (entry.scopeQuestion || entry.code==='—') continue;
        chooseConsultationService(cnae,index);
        for (const [indicator,classification] of rtcCandidates) {
          if (!$('rtc-place-box').hidden) {
            $('rtc-place').value=indicator;
            $('rtc-place').dispatchEvent(new Event('change'));
          }
          if (!$('rtc-treatment-box').hidden) {
            $('rtc-treatment').value=classification;
            $('rtc-treatment').dispatchEvent(new Event('change'));
          }
          if (rtcResolved?.[0]!==indicator || rtcResolved?.[1]!==classification) throw Error(entry.name);
          const model=$('campos-fiscais-rapidos').textContent;
          if (!model.includes(indicator)||!model.includes(classification)) throw Error('Prévia simples');
          checked++;
        }
      }
      chooseConsultationService('8121-4/00',0);
      $('rtc-treatment').value='unknown';
      $('rtc-treatment').dispatchEvent(new Event('change'));
      if (rtcResolved || !$('campos-fiscais-rapidos').textContent.includes('A confirmar')) throw Error('Contrato pendente');
      $('rtc-treatment').value='000001';
      $('rtc-treatment').dispatchEvent(new Event('change'));
      switchConsultationMode('advanced');
      $('regime').value='Lucro Presumido';
      $('contratacao').value='Serviço contratado por resultado';
      $('tomador').value='Pessoa jurídica privada';
      form.requestSubmit();
      $('rtc-treatment').value='200045';
      $('rtc-treatment').dispatchEvent(new Event('change'));
      if (!prepareInvoicePreview() || !$('print-classificacao').textContent.includes('200045') ||
          !$('print-classificacao').textContent.includes('020201')) throw Error('Códigos na impressão');
      return checked;
    });
    assert.ok(rtcChecks>0);
    console.log(rtcChecks+' combinações de contrato conferidas.');
    await page.setViewportSize({width:680,height:950});
    await el('#modo-simples').click();
    await el('#atividade').selectOption('4311-8/01');
    await el('#enquadramento').selectOption({label:'Demolição de edifício ou estrutura'});
    await el('#rtc-place').selectOption({label:'Imóvel comum'});
    await el('#rtc-treatment').selectOption('200046');
    const model = '#campos-fiscais-rapidos';
    assert.match(await el(model+' dd').first().innerText(),/^020201/);
    assert.match(await el(model+' dd').last().innerText(),/^200046/);
    await shot('rtc-perguntas','#rtc-place-box','#rtc-treatment-box');
    await shot('rtc-indicador',model+' dt:first-child',model+' dd:nth-child(2)');
    await shot('rtc-classificacao',model+' dt:nth-last-child(2)',model+' dd:last-child');
    await el('#rtc-treatment').selectOption('unknown');
    assert.match(await el(model+' dd').last().innerText(),/A confirmar/);
    assert.match(await el(model+' dd').first().innerText(),/^020201/);
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:800});
      const help = await page.evaluate(() => {
        const section = document.querySelector('#ajuda');
        return {
          width:document.documentElement.scrollWidth,
          downloads:section.querySelectorAll('a[download]').length,
          first:section.querySelector('a[download]').getBoundingClientRect().top - section.getBoundingClientRect().top,
        };
      });
      assert.ok(help.width <= width && help.first < 500);
      assert.equal(help.downloads,4);
    }
  } finally { await browser.close(); }
}
capture().catch(error => {console.error(error);process.exitCode=1;});
