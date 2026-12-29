// Run from the repository root with node packages/blood/scripts/bench-packs.mjs
// Add --tagged to measure t"…" calls. The default measures @derive fields.
// Synthetic localized notifications, generated offline. The source-only build is a size baseline.
// One process per locale and scope. Setup includes setting the locale, reading the selected packs,
// verifying their hashes and indexing the text. The operating system can cache file reads.
// Lookup includes runtime index dispatch, a generated typed call and a sampled byte check.
// Timings use the median across locales after each process discards its first lookup pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { arch, cpus, platform, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const tagged = process.argv.includes('--tagged');
const projects = [
  'Acorn Studio',
  'Atlas Design',
  'Bellwether',
  'Blue Harbor',
  'Cedar Ridge',
  'Coral Labs',
  'Evergreen',
  'Finch & Co.',
  'Linden House',
  'Meridian',
  'Northstar',
  'Orchid Press',
  'Paper Kite',
  'Pine Works',
  'Solstice',
  'Westbridge',
];
const features = ['inbox', 'collaboration', 'reports', 'settings'];
const notifications = {
  en: [
    'Inbox|Saved searches|Team calendar|Shared files|Activity log|Usage reports|Access requests|Notification settings',
    'Review the latest changes before the weekly digest goes to everyone in your workspace.',
    'Download a copy of the recent activity to share with your team before the next meeting.',
    'Only workspace owners can change who receives email updates about this section.',
    'Your connection was interrupted. We will sync your changes when you are back online.',
  ],
  es: [
    'Bandeja de entrada|Búsquedas guardadas|Calendario del equipo|Archivos compartidos|Registro de actividad|Informes de uso|Solicitudes de acceso|Ajustes de notificaciones',
    'Revisa los últimos cambios antes de que se envíe el resumen semanal a todo el espacio de trabajo.',
    'Descarga una copia de la actividad reciente para compartirla con el equipo antes de la próxima reunión.',
    'Solo los propietarios del espacio pueden cambiar quién recibe las novedades de esta sección por correo.',
    'Se interrumpió la conexión. Sincronizaremos tus cambios cuando vuelvas a estar en línea.',
  ],
  de: [
    'Posteingang|Gespeicherte Suchen|Teamkalender|Geteilte Dateien|Aktivitätsprotokoll|Nutzungsberichte|Zugriffsanfragen|Benachrichtigungseinstellungen',
    'Prüfe die letzten Änderungen, bevor alle im Arbeitsbereich die Wochenübersicht erhalten.',
    'Lade eine Kopie der letzten Aktivitäten herunter und teile sie vor dem nächsten Treffen mit deinem Team.',
    'Nur die Inhaber des Arbeitsbereichs können festlegen, wer zu diesem Bereich E-Mails erhält.',
    'Die Verbindung wurde unterbrochen. Wir synchronisieren deine Änderungen, sobald du wieder online bist.',
  ],
  fr: [
    'Boîte de réception|Recherches enregistrées|Agenda partagé|Fichiers partagés|Journal d’activité|Rapports d’utilisation|Demandes d’accès|Paramètres des notifications',
    'Vérifiez les dernières modifications avant l’envoi du résumé hebdomadaire à tout l’espace de travail.',
    'Téléchargez une copie de l’activité récente pour la partager avec votre équipe avant la prochaine réunion.',
    'Seuls les propriétaires de l’espace peuvent choisir qui reçoit les mises à jour de cette section par e-mail.',
    'La connexion a été interrompue. Nous synchroniserons vos modifications dès votre reconnexion.',
  ],
  it: [
    'Posta in arrivo|Ricerche salvate|Calendario del team|File condivisi|Registro attività|Rapporti di utilizzo|Richieste di accesso|Impostazioni notifiche',
    'Controlla le ultime modifiche prima che il riepilogo settimanale venga inviato a tutti nello spazio di lavoro.',
    'Scarica una copia delle attività recenti da condividere con il team prima della prossima riunione.',
    'Solo i proprietari dello spazio possono cambiare chi riceve gli aggiornamenti di questa sezione via email.',
    'La connessione si è interrotta. Sincronizzeremo le modifiche quando tornerai online.',
  ],
  pt: [
    'Caixa de entrada|Pesquisas salvas|Calendário da equipe|Arquivos compartilhados|Registro de atividades|Relatórios de uso|Pedidos de acesso|Configurações de notificações',
    'Revise as últimas alterações antes do envio do resumo semanal a todos no espaço de trabalho.',
    'Baixe uma cópia da atividade recente para compartilhar com a equipe antes da próxima reunião.',
    'Somente os proprietários do espaço podem alterar quem recebe as novidades desta seção por e-mail.',
    'A conexão foi interrompida. Sincronizaremos as alterações quando você estiver online novamente.',
  ],
  ja: [
    '受信トレイ|保存した検索|チームカレンダー|共有ファイル|アクティビティログ|利用状況レポート|アクセス申請|通知設定',
    'ワークスペースの全員に週間ダイジェストが送信される前に、最新の変更内容を確認してください。',
    '次の会議の前に、最近のアクティビティのコピーをダウンロードしてチームと共有してください。',
    'このセクションの更新メールの送信先を変更できるのは、ワークスペースの所有者だけです。',
    '接続が切れました。オンラインに戻ると変更内容が同期されます。',
  ],
  ko: [
    '받은 편지함|저장된 검색|팀 캘린더|공유 파일|활동 기록|사용량 보고서|액세스 요청|알림 설정',
    '워크스페이스의 모든 구성원에게 주간 요약이 전송되기 전에 최근 변경 사항을 확인하세요.',
    '다음 회의 전에 최근 활동 내역을 다운로드하여 팀원들과 공유하세요.',
    '워크스페이스 소유자만 이 섹션의 업데이트를 이메일로 받을 사람을 변경할 수 있습니다.',
    '연결이 끊어졌습니다. 온라인 상태로 돌아오면 변경 사항이 동기화됩니다.',
  ],
  zh: [
    '收件箱|已保存的搜索|团队日历|共享文件|活动日志|使用情况报告|访问申请|通知设置',
    '在每周摘要发送给工作区的所有成员之前，请检查最近的更改。',
    '下载一份最近的活动记录，在下次会议前与团队成员分享。',
    '只有工作区所有者才能更改接收此版块更新邮件的人员名单。',
    '连接已中断。重新联网后，我们会同步你所做的更改。',
  ],
};

const labels = Object.fromEntries(
  Object.entries(notifications).map(([locale, [titles, ...actions]]) => [
    locale,
    titles
      .split('|')
      .flatMap((title) =>
        projects.flatMap((project) =>
          actions.map((action) => `${project} · ${title} — ${action}`)
        )
      ),
  ])
);
const locales = Object.keys(labels).filter((locale) => locale !== 'en');
const count = labels.en.length;
const perFeature = count / features.length;
const iterations = count * 128;
const passes = 7;
const chunks = Object.fromEntries(
  features.map((name) => [name, [name + '.blood']])
);
const cli =
  process.env.GT_CLI ||
  resolve(import.meta.dirname, '../../javascript/cli/dist/main.js');
const blood = process.env.BLOOD || 'blood';
const sdkSource = resolve(import.meta.dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'gt-blood-packs-'));
const app = join(scratch, 'bench');
const file = (name) => join(app, name);
const write = (name, text) => writeFileSync(file(name), text);

function run(command, args) {
  const executable = /[\\/]/.test(command) ? resolve(command) : command;
  const result = spawnSync(executable, args, {
    cwd: app,
    encoding: 'utf8',
    timeout: 360000,
    maxBuffer: 4 << 20,
    env: { ...process.env, CI: '1', BLOOD_NO_VERDICT_CACHE: '1' },
  });
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(' ')}\n${result.stdout}${result.stderr}`
  );
  return result.stdout.trim();
}

function gt(...args) {
  return /\.[cm]?js$/.test(cli)
    ? run(process.execPath, [resolve(cli), ...args])
    : run(cli, args);
}

function configure(blood) {
  write(
    'gt.config.json',
    JSON.stringify({
      defaultLocale: 'en',
      locales,
      src: Object.values(chunks).flat(),
      blood,
      files: { gt: { output: 'translations/[locale].json' } },
    })
  );
}

function setup() {
  const sdk = join(scratch, 'gt');
  mkdirSync(sdk);
  mkdirSync(app);
  for (const name of readdirSync(sdkSource)) {
    if (
      /\.(blood|c)$/.test(name) &&
      !/(?:workspace|_tests)\.blood$/.test(name)
    ) {
      copyFileSync(join(sdkSource, name), join(sdk, name));
    }
  }
  writeFileSync(
    join(scratch, 'workspace.blood'),
    'Workspace { members: ["gt", "bench"] }\n'
  );
  write(
    'package.blood',
    `Package {
    name: "bench"
    deps: [Dep { name: "gt", source: .Path { path: "../gt" }, allow_ffi: true }]
}
`
  );
  for (const [index, name] of features.entries()) {
    const start = index * perFeature;
    const slice = labels.en.slice(start, start + perFeature);
    if (tagged) {
      // Keep the call sites in their original feature files so chunk assignment is identical.
      const calls = slice.map(
        (text, i) =>
          `fn label_${i + start}() -> str needs { t.Intl } { t${JSON.stringify(text)} }`
      );
      write(name + '.blood', `namespace bench\n\n${calls.join('\n')}\n`);
      continue;
    }
    const fields = slice.map(
      (text, i) => `    label_${i + start}: str = ${JSON.stringify(text)}`
    );
    write(
      name + '.blood',
      `namespace bench\n\n@derive(gt.Messages)\npub struct Screen${index} {\n${fields.join('\n')}\n}\n`
    );
  }
  configure({ mode: 'embedded' });
  gt('generate', '--source-only');
  const source = JSON.parse(readFileSync(file('translations/en.json'), 'utf8'));
  const hashes = new Map(
    Object.entries(source).map(([hash, text]) => [text, hash])
  );
  assert.equal(hashes.size, count);
  for (const locale of locales) {
    assert.equal(labels[locale].length, count);
    assert.equal(new Set(labels[locale]).size, count);
    const catalog = labels.en.map((text, i) => {
      assert(hashes.has(text), 'Missing source label ' + text);
      assert.notEqual(labels[locale][i], text);
      return [hashes.get(text), labels[locale][i]];
    });
    write(
      `translations/${locale}.json`,
      JSON.stringify(Object.fromEntries(catalog))
    );
  }
}

// Select a call site by runtime index, so all labels survive dead code elimination.
// The untimed FNV-1a pass checks every byte of the returned strings in source order.
function program(packed) {
  const receiver = tagged ? '' : 't.';
  const arms = labels.en.map(
    (_, i) =>
      `        ${i === count - 1 ? '_' : i + 'u64'} => ${receiver}label_${i}(),`
  );
  const measure = 'measure(size, before)?';
  const run = packed
    ? `let catalog = t.catalog(locale)
        for index in 0..num_features {
            let feature = names[index]
            let data = std.sys.Fs.read(catalog.pack_path(feature))?
            if !catalog.load(feature, data) { return 1 }
        }
        provide { t.Packs(catalog) } { ${measure} }`
    : measure;
  return `namespace bench

fn lookup(id: u64) -> str needs { t.Intl } {
    match id {
${arms.join('\n')}
    }
}

pub fn main() -> u8 needs { std.sys.Stdio, std.sys.Env, std.sys.Fs } fails { std.sys.IoError } {
    let locale = std.sys.Env.arg(0) ?? "en"
    let names: Vec<str> = ${JSON.stringify(features)}
    let num_features = if (std.sys.Env.arg(1) ?? "") == "all" { names.len() } else { 1u64 }
    let size = num_features * ${perFeature}u64
    let before = std.perf.now_ns()
    provide { t.Intl } {
        t.set_locale(locale)
        ${run}
    }
}

fn measure(size: u64, before: u64) -> u8 needs { t.Intl, std.sys.Stdio } fails { std.sys.IoError } {
    if std.u64.black_box(t.locale().len()) == 0 { return 2 }
    let setup_ns = std.perf.now_ns() - before
    let digest = 14695981039346656037u64
    for i in 0..size {
        let text = lookup(i)
        for k in 0..text.len() {
            digest = (digest ^ text.byte(k).to_u64()).wrapping_mul(1099511628211)
        }
        digest = digest.wrapping_mul(1099511628211)
    }
    let samples: Vec<u64> = []
    let sum = 0u64
    for pass in 0..${passes + 1}u64 {
        let start = std.perf.now_ns()
        for i in 0..${iterations}u64 {
            let index = std.u64.black_box(i * 173 % size)
            let text = lookup(index)
            sum += std.u64.black_box(text.len() + text.byte(text.len() / 2).to_u64())
        }
        if pass > 0 { samples.push(std.perf.now_ns() - start) }
    }
    samples.sort()
    let elapsed = samples[${Math.floor(passes / 2)}]
    std.sys.Stdio.write_out("\${setup_ns} \${elapsed} \${digest} \${sum}\\n")?
    0
}
`;
}

function verify(lines, digest, sum) {
  let hash = 14695981039346656037n;
  let value = 0;
  for (const line of lines) {
    const bytes = Buffer.from(line);
    value += bytes.length + bytes[Math.floor(bytes.length / 2)];
    for (const b of bytes)
      hash = BigInt.asUintN(64, (hash ^ BigInt(b)) * 1099511628211n);
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  assert.equal(digest, hash.toString(), 'Wrong translated bytes');
  assert.equal(
    Number(sum),
    value * (iterations / lines.length) * (passes + 1),
    'Wrong timed checksum'
  );
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}

function sizes(paths) {
  const stats = paths.map((name) => statSync(name));
  return {
    bytes: stats.reduce((n, st) => n + st.size, 0),
    allocatedBytes: stats.reduce((n, st) => n + st.blocks * 512, 0),
  };
}

function benchmark(mode) {
  const packed = mode === 'packs';
  const baseline = mode === 'source';
  const binary = join(scratch, 'app');
  configure(
    packed
      ? { mode, chunks }
      : { mode: 'embedded', locales: baseline ? [] : locales }
  );
  write('main.blood', program(packed));
  gt('blood', '--strict');
  run(blood, ['build', 'bench.main', '--release', '-o', binary]);

  const executable = sizes([binary]);
  if (packed) {
    const bytes = readFileSync(binary);
    for (const locale of locales) {
      assert(
        !bytes.includes(labels[locale][0]),
        'Unexpected embedded translation for ' + locale
      );
    }
  }
  const results = {
    executable,
    generatedBytes: statSync(file('gt_generated.blood')).size,
  };
  const selected = baseline ? ['en'] : locales;
  const checksums = {};
  for (const scope of baseline ? ['all'] : ['one', 'all']) {
    const active = scope === 'one' ? features.slice(0, 1) : features;
    const setup = [];
    const lookup = [];
    const files = [];
    const perLocale = [];
    for (const locale of selected) {
      const args = [locale, scope];
      const [start, elapsed, digest, sum] = run(binary, args).split(/\s+/);
      verify(labels[locale].slice(0, active.length * perFeature), digest, sum);
      if (scope === 'all') checksums[locale] = BigInt(digest).toString(16);
      if (baseline) continue;
      setup.push(Number(start));
      lookup.push(Number(elapsed) / iterations);
      const paths = packed
        ? active.map((name) =>
            file(`translations/packs/${locale}/${name}.gtpack`)
          )
        : [];
      files.push(...paths);
      perLocale.push(sizes(paths));
    }
    if (baseline) continue;
    const packs = sizes(files);
    results[scope] = {
      labels: active.length * perFeature,
      medianSetupNs: median(setup),
      medianLookupNs: Number(median(lookup).toFixed(2)),
      resourceFiles: files.length,
      medianPackBytesPerLocale: median(perLocale.map((p) => p.bytes)),
      medianBundleBytesForOneLocale:
        executable.bytes + median(perLocale.map((p) => p.bytes)),
      medianAllocatedBytesForOneLocale:
        executable.allocatedBytes +
        median(perLocale.map((p) => p.allocatedBytes)),
      packsAcrossLocales: packs,
      bundleBytesAcrossLocales: executable.bytes + packs.bytes,
      allocatedBytesAcrossLocales:
        executable.allocatedBytes + packs.allocatedBytes,
    };
  }
  results.checksums = checksums;
  return results;
}

try {
  setup();
  const report = {
    cpu: cpus()[0]?.model,
    platform: platform(),
    arch: arch(),
    node: process.version,
    blood: run(blood, ['--version']),
    gt: gt('--version'),
    ...(tagged ? { api: 'tagged' } : {}),
    labels: count,
    locales,
    features,
    iterations,
    passes,
  };
  for (const mode of ['source', 'embedded', 'packs'])
    report[mode] = benchmark(mode);
  assert.deepEqual(report.packs.checksums, report.embedded.checksums);
  console.log(JSON.stringify(report, null, 2));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
