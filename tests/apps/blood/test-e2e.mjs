// Node 22+. Run in a scratch workspace so neither GT nor Blood can rewrite the checkout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  cpSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { testStrings } from './test-strings.mjs';

const root = resolve(import.meta.dirname, '../../..');
const example = join(import.meta.dirname, 'inbox');
const cloud = process.argv.includes('--cloud');
const cli = process.env.GT_CLI || join(root, 'packages/cli/dist/main.js');
const blood = process.env.BLOOD || 'blood';
if (cloud) {
  const url = new URL(process.env.GT_API_URL);
  assert(
    ['127.0.0.1', '[::1]'].includes(url.hostname),
    'Use a loopback GT_API_URL and a disposable project'
  );
}
const scratch = mkdtempSync(join(tmpdir(), 'gt-blood-'));
const cwd = join(scratch, 'app');
const file = (name) => join(cwd, name);
const read = (name) => readFileSync(file(name), 'utf8');
const json = (name) => JSON.parse(read(name));
const write = (name, value) => writeFileSync(file(name), value);
const env = { ...process.env, CI: '1', BLOOD_NO_VERDICT_CACHE: '1' };

function run(command, args, failure) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 360000,
  });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (failure) {
    assert(result.status > 0, 'Expected failure from ' + args.join(' '));
    assert.match(output, failure);
    return output;
  } else {
    assert.equal(result.status, 0, args.join(' ') + '\n' + output);
    console.log(args.join(' '), '✓');
    if (args[0] === 'test') {
      assert.match(output, /passed=[1-9]/);
      console.log(output.trim());
    }
  }
}

function gt(args, failure) {
  return cli.endsWith('.js')
    ? run(process.execPath, [cli, ...args], failure)
    : run(cli, args, failure);
}

try {
  mkdirSync(cwd, { recursive: true });
  for (const name of ['package.blood', 'src', 'native']) {
    cpSync(join(root, 'packages/blood', name), join(scratch, 'gt', name), {
      recursive: true,
    });
  }
  copyFileSync(join(root, 'package.lock'), join(scratch, 'package.lock'));
  writeFileSync(
    join(scratch, 'workspace.blood'),
    'Workspace { members: ["gt", "app"] }\n'
  );
  for (const name of [
    'main.blood',
    'inbox_tests.blood',
    'package.blood',
    'gt.config.json',
  ]) {
    copyFileSync(join(example, name), file(name));
  }
  gt(['validate']);
  gt(['generate', '--source-only', '--metadata']);
  const source = json('translations/en.json');
  const metadata = json('translations/en.metadata.json');
  assert.deepEqual(
    source,
    JSON.parse(readFileSync(join(example, 'translations/en.json'), 'utf8'))
  );
  assert.deepEqual(
    metadata,
    JSON.parse(
      readFileSync(join(example, 'translations/en.metadata.json'), 'utf8')
    )
  );
  assert.equal(Object.keys(source).length, 6);
  for (const hash in source)
    assert.equal(metadata[hash].dataFormat, 'MESSAGE_TREE');
  assert(!existsSync(file('translations/es.json')));
  const generated = 'gt_generated.blood';
  const target = 'translations/es.json';
  if (cloud) {
    gt([
      'translate',
      '--branch',
      'main',
      '--disable-branch-detection',
      '--force',
      '--timeout',
      '300',
    ]);
    assert(
      existsSync(file(generated)),
      'translate should generate Blood automatically'
    );
    const fresh = json(target);
    rmSync(file(target));
    rmSync(file(generated));
    gt([
      'download',
      '--branch',
      'main',
      '--disable-branch-detection',
      '--force-download',
    ]);
    assert.deepEqual(json(target), fresh);
    assert(
      existsSync(file(generated)),
      'download should regenerate code after a clean checkout'
    );
  } else {
    copyFileSync(join(example, target), file(target));
    gt(['blood', '--strict']);
    assert.equal(
      read(generated),
      readFileSync(join(example, generated), 'utf8')
    );
  }
  gt(['blood', '--strict', '--check']);
  const api = read(generated);
  assert.match(api, /^namespace t$/m);
  assert.match(api, /^pub bundle Intl\b/m);
  assert.match(api, /^pub fn plural\b/m);
  assert.match(api, /^pub const COUNT\b/m);
  assert.match(api, /^pub fn help_links\b/m);
  assert.doesNotMatch(api, /^pub (?:struct Catalog|layer Packs|fn catalog)\b/m);
  const translated = json(target);
  for (const hash in source)
    assert.notDeepEqual(translated[hash], source[hash], hash);
  run(blood, ['check']);
  run(blood, ['test', '--release']);
  const app = join(
    scratch,
    process.platform === 'win32' ? 'inbox.exe' : 'inbox'
  );
  run(blood, ['build', 'desk.main', '--release', '-o', app]);
  const main = read('main.blood');
  function render(source, suffix) {
    if (process.platform !== 'darwin') return [];
    const frames = [];
    for (const locale of ['en', 'es']) {
      // Exercise a real window at both locales, independent of the test host's language.
      const root = 'provide { ui.WindowHost, t.Intl } {';
      assert(source.includes(root));
      write(
        'main.blood',
        source.replace(root, `${root}\n        t.set_locale("${locale}")`)
      );
      run(blood, ['build', 'desk.main', '--release', '-o', app]);
      const image = locale + suffix + '.png';
      run(app, ['--headless-render', image, '--frames', '2']);
      const frame = readFileSync(file(image));
      assert.equal(frame.subarray(1, 4).toString(), 'PNG');
      frames.push(frame);
      if (process.env.GT_RENDER_DIR)
        copyFileSync(file(image), join(process.env.GT_RENDER_DIR, image));
    }
    assert(!frames[0].equals(frames[1]), 'Locale switch should change the UI');
    write('main.blood', source);
    return frames;
  }
  const embedded = render(main, '');
  const good = read(generated);
  const original = read('gt.config.json');
  const split = json('gt.config.json');
  split.blood = { mode: 'packs', chunks: { inbox: ['main.blood'] } };
  split.src.push('shared.blood');
  write(
    'shared.blood',
    `namespace desk
fn shared_reset() -> str needs { t.Intl } { t"Reset" }
`
  );
  write('gt.config.json', JSON.stringify(split));
  if (cloud) {
    rmSync(file(generated));
    rmSync(file(target));
    gt([
      'download',
      '--branch',
      'main',
      '--disable-branch-detection',
      '--force-download',
    ]);
    assert.deepEqual(json(target), translated);
  } else gt(['blood', '--strict']);
  gt(['blood', '--strict', '--check']);
  assert(!read(generated).includes('Hola'));
  const pack = (feature) => 'translations/packs/es/' + feature + '.gtpack';
  const common = readFileSync(file(pack('common')));
  const inbox = readFileSync(file(pack('inbox')));
  const broken = Buffer.from(inbox);
  broken[broken.length - 1] ^= 1;
  write(pack('inbox'), broken);
  gt(['blood', '--check'], /out of date/);
  assert(readFileSync(file(pack('inbox'))).equals(broken));
  gt(['blood', '--strict']);
  assert(readFileSync(file(pack('inbox'))).equals(inbox));
  // Use the downloaded bytes as fixtures to run without I/O effects in draw.
  const packed =
    main.replace(
      /^        (ui\.run\(.*\))$/m,
      `        let catalog = loaded("es")
        provide { t.Packs(catalog) } { $1 }`
    ) +
    `
fn loaded(lang: str) -> t.Catalog {
    let m = t.catalog(lang)
    let common: Vec<u8> = [${common.join(',')}]
    let inbox: Vec<u8> = [${inbox.join(',')}]
    assert m.load("common", common)
    assert m.load("inbox", inbox)
    move m
}

test "feature packs fallback and atomic updates" {
    let m = t.catalog("es-MX")
    let name = "Ada"
    let inbox: Vec<u8> = [${inbox.join(',')}]
    let broken: Vec<u8> = [${broken.join(',')}]
    assert !m.has_pack("inbox")
    assert m.pack_path("inbox") == "${pack('inbox')}"
    assert m.pack_path("unknown") == ""
    assert !m.load("common", inbox)
    assert !m.load("unknown", inbox)
    assert !m.load("inbox", broken)
    provide { t.Intl } {
        t.set_locale("es-MX")
        provide { t.Packs(m) } {
            assert t.locale() == "es"
            assert t"Hello, $name!" == "Hello, Ada!"
            assert summary(2, "Lin") == "2 unread messages from Lin"
        }
        assert m.load("inbox", inbox)
        assert !m.load("inbox", broken)
        assert m.has_pack("inbox")
        assert !m.has_pack("common")
        provide { t.Packs(m) } {
            let greeting = t"Hello, $name!"
            assert greeting.contains(name)
            assert greeting != "Hello, Ada!"
            assert std.text.ascii_lower_str(summary(2, "Lin")).contains("mensaj")
            assert t"Reset" == "Reset"
            assert shared_reset() == "Reset"
            let links: gt.Interactive<Msg> = t.help_links(guide: .Help)
            assert links.message.plain() != "Read the getting started guide."
            assert links.actions[0].msg == .Help
            let ready = loaded("es")
            provide { t.Packs(ready) } {
                assert t"Reset" != "Reset"
                assert t"Reset" == shared_reset()
                t.set_locale("en")
                assert t"Reset" == "Reset"
                assert summary(2, "Lin") == "2 unread messages from Lin"
                t.set_locale("es")
                assert t"Reset" != "Reset"
            }
            assert t"Reset" == "Reset"
        }
        assert t.locale() == "es"
        assert t"Hello, $name!" == "Hello, Ada!"
    }
}
`;
  assert(packed.includes('provide { t.Packs(catalog) } { ui.run('));
  write('main.blood', packed);
  gt(['blood', '--strict', '--check']);
  run(blood, ['test', '--release', '-k', 'feature packs']);
  run(blood, ['test', '--release', '-k', 'button and link actions']);
  const frames = render(packed, '-packed');
  frames.forEach((frame, i) =>
    assert(frame.equals(embedded[i]), 'Packed frame should match embedded UI')
  );
  console.log(
    'Embedded and packed translations, shared and corrupt resources ✓'
  );
  write('main.blood', main);
  rmSync(file('shared.blood'));
  write('gt.config.json', original);
  gt(['blood', '--strict']);
  assert.equal(read(generated), good);
  const greeting = Object.keys(source).find(
    (hash) => source[hash][0] === 'Hello, '
  );
  assert(greeting);
  write(
    target,
    JSON.stringify({ ...translated, [greeting]: 'Lost the variable' })
  );
  gt(['blood'], /missing|match its source/i);
  delete translated[greeting];
  write(target, JSON.stringify(translated));
  gt(['blood', '--strict'], /Missing es translation/);
  gt(['blood', '--check'], /out of date/);
  assert.equal(read(generated), good);

  function change(before, after) {
    assert(main.includes(before), 'Missing fixture source ' + before);
    write('main.blood', main.replace(before, after));
  }
  change('let name = "Ada"', 'let name = State {}');
  run(blood, ['check'], /Part|trait_impl/);
  change('t"Hello, $name!"', 't"Hello, ${t.COUNT}!"');
  run(blood, ['check'], /type_mismatch[\s\S]*t\.COUNT/);
  gt(['validate'], /t\.COUNT.*branch/i);
  change('t.plural(n,', 't.plural("two",');
  run(blood, ['check'], /i64/);
  change('guide: .Help', 'wrong: .Help');
  run(blood, ['check'], /guide|wrong/);
  change('guide: .Help', 'guide: .UnknownAction');
  run(blood, ['check'], /UnknownAction|Msg/);
  change(
    'one: t.part"${t.COUNT} unread message from $sender"',
    'onee: t.part"${t.COUNT} unread message from $sender"'
  );
  run(blood, ['check'], /onee/);
  gt(['validate'], /onee/);
  change('other: t.part"${t.COUNT} unread messages from $sender"', '');
  run(blood, ['check'], /other/);
  gt(['validate'], /other/);
  change(
    'other: t.part"${t.COUNT} unread messages from $sender"',
    'other: sender.clone()'
  );
  run(blood, ['check']);
  gt(['validate'], /literal/);
  change('provide { ui.WindowHost, t.Intl }', 'provide { ui.WindowHost }');
  run(blood, ['check'], /service_wiring|needs .*Intl|needs .*Locale/);
  change(
    'help: str = "Read the <guide>getting started guide</guide>."',
    'help: i64 = 1'
  );
  run(blood, ['check'], /gt.Messages fields must have type str/);
  console.log(
    'Invalid catalogs, stale output, missing scopes, incorrect calls and invalid derive rejected ✓'
  );

  // Extra features use the ordinary missing-locale fallback, with no cloud upload.
  write(
    'main.blood',
    main + readFileSync(join(import.meta.dirname, 'features.blood.txt'), 'utf8')
  );
  const config = json('gt.config.json');
  config.locales.push('ar', 'zh', 'zh-Hant');
  write('gt.config.json', JSON.stringify(config));
  gt(['blood']);
  gt(['blood', '--check']);
  run(blood, ['test', '--release', '-k', 'generated formats']);
  const features = read('main.blood');
  write('main.blood', features.replace('.Member => t"Read"', ''));
  run(blood, ['check'], /exhaustive|Member|missing/i);
  write('main.blood', features.replace('t.ordinal(n,', 't.ordinal("first",'));
  run(blood, ['check'], /i64/);
  write(
    'main.blood',
    features.replace('t.fractional(n,', 't.fractional("heavy",')
  );
  run(blood, ['check'], /f64/);
  write(
    'main.blood',
    features.replace(
      'other: t.part"${t.COUNT} pounds"',
      'many: t.part"${t.COUNT} pounds"'
    )
  );
  run(blood, ['check'], /other/);
  gt(['validate'], /other/);
  write(
    'main.blood',
    features.replace('profile: .Read, guide: .Help', 'profile: .Read')
  );
  run(blood, ['check'], /guide/);
  console.log(
    'Incomplete matches, wrong ordinals, missing other and missing actions rejected ✓'
  );

  // Pin the translated order to exercise a move that a model might not choose.
  write('main.blood', features);
  config.blood = { mode: 'packs', locales: ['es'] };
  write('gt.config.json', JSON.stringify(config));
  gt(['generate', '--source-only']);
  const invite = Object.entries(json('translations/en.json')).find(
    ([, tree]) =>
      Array.isArray(tree) && tree[0] === 'See ' && tree[1]?.[0] === 'profile'
  );
  assert(invite);
  write(
    target,
    JSON.stringify({
      [invite[0]]: [
        ['guide', 'tag', 'Más'],
        ' sobre ',
        ['profile', 'tag', [['who']]],
        '.',
      ],
    })
  );
  gt(['blood']);
  const data = readFileSync(file(pack('common')));
  write(
    'main.blood',
    features +
      `
test "translated actions follow reordered packed runs" {
    let catalog = t.catalog("es")
    let data: Vec<u8> = [${data.join(',')}]
    assert catalog.load("common", data)
    provide { t.Intl } {
        t.set_locale("es")
        provide { t.Packs(catalog) } {
            let content = invitation("Ada")
            assert content.message.plain() == "Más sobre Ada."
            let clicked: Vec<Msg> = []
            content.each(mut clicked) { mut out, move run, move action =>
                if action is .Some(msg) { out.push(msg) }
            }
            assert clicked == [.Help, .Read]
        }
    }
}
`
  );
  gt(['blood', '--check']);
  run(blood, [
    'test',
    '--release',
    '-k',
    'translated actions follow reordered packed runs',
  ]);
  testStrings({
    gt,
    blood,
    run,
    read,
    write,
    json,
    cloud,
    bytes: (name) => readFileSync(file(name)),
    remove: (name) => rmSync(file(name)),
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
