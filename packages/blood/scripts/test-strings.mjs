// Run against generated GT message trees in the disposable inbox package.
import assert from 'node:assert/strict';

const source = `namespace desk

priv fn status(n: i64) -> str needs { t.Intl } {
    t"Status \${t.Plural { n, eq_neg_1: "unknown", eq_42: "answer", one: t.part"\${t.COUNT} item", other: t.part"\${t.COUNT} items" }}"
}

priv fn place(n: i64) -> str needs { t.Intl } {
    t"Place \${t.Ordinal { n, one: t.part"\${t.COUNT}st", two: t.part"\${t.COUNT}nd", few: t.part"\${t.COUNT}rd", other: t.part"\${t.COUNT}th" }}"
}

priv fn weight(n: f64) -> str needs { t.Intl } {
    t"Weight \${t.Fractional { n, one: t.part"\${t.COUNT} gram", other: t.part"\${t.COUNT} grams" }}"
}

priv fn report(name: str, n: i64, folder: str) -> str needs { t.Intl } {
    t"Report $name has \${t.Plural { n, one: t.part"\${t.COUNT} file", other: t.part"\${t.COUNT} files" }} in $folder"
}

priv fn detail(name: str, n: i64, mass: f64, room: str) -> str needs { t.Intl } {
    t"Batch \${t.Plural {
        n,
        eq_0: "no boxes",
        one: t.part"$name packed one box",
        other: t.part"$name packed \${t.COUNT} boxes of \${t.Fractional { n: mass, one: t.part"\${t.COUNT} gram", other: t.part"\${t.COUNT} grams" }}"
    }} in $room"
}

priv fn price_pair(price: f64) -> str needs { t.Intl } {
    t"Price \${t.currency(price, "USD")} or \${t.currency(price, "EUR")}"
}

priv fn cost(price: f64, usd: bool) -> str needs { t.Intl } {
    if usd { t"Cost \${t.currency(price, "USD")}" }
    else { t"Cost \${t.currency(price, "EUR")}" }
}

priv fn ratio(x: f64) -> str needs { t.Intl } {
    t"Ratio \${t.num(x)} or \${t.num(x, "percent")}"
}

priv fn schedule(ms: i64) -> str needs { t.Intl } {
    t"Date \${t.date(ms, "short")} at \${t.time(ms)}"
}

priv fn info(ok: bool, count: i64) -> str needs { t.Intl } {
    t"Ready $ok $count"
}

priv fn modify(archive: bool, name: str) -> str needs { t.Intl } {
    t"\${t.derive(if archive { "Archive" } else { "Delete" })} project $name"
}

priv fn distance(x: f64) -> str needs { t.Intl } {
    t"Distance \${t.unit(x, "kilometer")}"
}

priv fn audience(x: f64) -> str needs { t.Intl } {
    t"Audience \${t.num(x, "compact")}"
}

@derive(gt.Messages)
priv struct Invoice {
    priv more: str = "See <guide>{topic}</guide>."
    @gt.Messages(context: "Invoice payments")
    priv due: str = "Pay {amount, number, ::currency/USD} today"
}
@derive(Copy, Eq) priv enum Action { Open }

test "tagged strings with counts, branches and formatting" {
    let ms = 1712312345678i64
    provide { t.Intl } {
        t.set_locale("en")
        assert modify(true, "Atlas") == "Archive project Atlas"
        assert modify(false, "Atlas") == "Delete project Atlas"
        assert distance(1.25).contains("1.25")
        assert audience(12000.0).contains("12K")
        assert t.due(amount: 12.5).contains("12.50")
        let guide: gt.Interactive<Action> = t.more_links(topic: "GT", guide: .Open)
        assert guide.message.plain() == "See GT."
        assert guide.actions[0].msg == .Open
        assert status(-1) == "Status unknown"
        assert status(42) == "Status answer"
        assert status(1) == "Status 1 item"
        assert status(7) == "Status 7 items"
        assert place(12) == "Place 12th"
        assert place(23) == "Place 23rd"
        assert weight(1.0) == "Weight 1 gram"
        assert weight(1.25) == "Weight 1.25 grams"
        assert report("Ada", 2, "Inbox") == "Report Ada has 2 files in Inbox"
        assert detail("Jo", 0, 1.0, "A") == "Batch no boxes in A"
        assert detail("Jo", 1, 1.0, "A") == "Batch Jo packed one box in A"
        assert detail("Jo", 2, 1.0, "A") == "Batch Jo packed 2 boxes of 1 gram in A"
        assert detail("Sam", 4, 1.25, "B") == "Batch Sam packed 4 boxes of 1.25 grams in B"
        assert price_pair(12.5) == "Price \${gt.currency("en", 12.5, "USD")} or \${gt.currency("en", 12.5, "EUR")}"
        assert cost(1.5, true) == "Cost \${gt.currency("en", 1.5, "USD")}"
        assert cost(1.5, false) == "Cost \${gt.currency("en", 1.5, "EUR")}"
        assert ratio(0.25) == "Ratio 0.25 or 25%"
        assert schedule(ms) == "Date \${gt.datetime("en", ms, "date", "short", "")} at \${gt.datetime("en", ms, "time", "medium", "")}"
        assert info(true, 8) == "Ready true 8"
    }
    provide { t.Intl } {
        t.set_locale("de")
        assert modify(false, "Atlas") == "Projekt Atlas löschen"
        assert modify(true, "Atlas") == "Projekt Atlas archivieren"
        assert distance(1.25).contains("1,25")
        assert t.due(amount: 12.5).contains("12,50")
        let guide: gt.Interactive<Action> = t.more_links(topic: "GT", guide: .Open)
        assert guide.message.plain() == "GT ansehen."
        assert status(-1) == "Stand unbekannt"
        assert status(42) == "Stand Antwort"
        assert place(23) == "Platz 23"
        assert weight(1.25) == "Gewicht 1,25 Gramm"
        assert report("Ada", 1, "Inbox") == "In Inbox hat Ada 1 Datei"
        assert detail("Jo", 0, 1.0, "A") == "In A verpackt niemand eine Kiste"
        assert detail("Jo", 1, 1.0, "A") == "In A verpackt Jo eine Kiste"
        assert detail("Sam", 4, 1.25, "B") == "In B verpackt Sam 4 Kisten zu 1,25 Gramm"
        assert price_pair(12.5) == "Preis \${gt.currency("de", 12.5, "EUR")} oder \${gt.currency("de", 12.5, "USD")}"
        assert cost(1.5, true) == "Kosten \${gt.currency("de", 1.5, "USD")}"
        assert cost(1.5, false) == "Kosten \${gt.currency("de", 1.5, "EUR")}"
        assert ratio(0.25) == "Anteil \${gt.number("de", 0.25, "percent", "")} oder 0,25"
        assert schedule(ms) == "Um \${gt.datetime("de", ms, "time", "medium", "")} am \${gt.datetime("de", ms, "date", "short", "")}"
        assert info(false, 7) == "7 bereit false"
    }
}
`;

// Keep the deliberately empty branch out of the cloud translation fixture.
const mixed = `
priv fn result(n: i64, name: str, mass: f64, room: str) -> str needs { t.Intl } {
    t.ordinal(n,
        eq_0: t.part"",
        one: "Winner",
        other: t.part"$name placed \${t.COUNT} and carried \${t.Fractional {
            n: mass,
            one: t.part"\${t.COUNT} gram",
            other: t.part"\${t.COUNT} grams to $room"
        }}"
    )
}

test "mixed branches and empty fragments" {
    provide { t.Intl } {
        t.set_locale("en")
        assert result(0, "Ada", 1.0, "A") == ""
        assert result(1, "Ada", 1.0, "A") == "Winner"
        assert result(2, "Ada", 1.0, "A") == "Ada placed 2 and carried 1 gram"
        assert result(4, "Sam", 1.25, "B") == "Sam placed 4 and carried 1.25 grams to B"
    }
}
`;

// Keep the source's formatter descriptors and reorder arguments in German.
// Lookup uses the hashes produced by this CLI run.
function german(tree) {
  const forms = (one, other) => ({ one: [0, one], other: [0, other] });
  switch (tree[0]) {
    case 'Status ':
      return [
        'Stand ',
        [
          'v0',
          'plural',
          {
            '=-1': 'unbekannt',
            '=42': 'Antwort',
            ...forms(' Eintrag', ' Einträge'),
          },
        ],
      ];
    case 'Place ':
      return ['Platz ', ['v0', 'selectordinal', { other: [0] }]];
    case 'Weight ':
      return ['Gewicht ', ['v0', 'plural', forms(' Gramm', ' Gramm')]];
    case 'Report ':
      return [
        'In ',
        ['v2'],
        ' hat ',
        ['v0'],
        ' ',
        ['v1', 'plural', forms(' Datei', ' Dateien')],
      ];
    case 'Batch ':
      return [
        'In ',
        ['v4'],
        ' verpackt ',
        [
          'v0',
          'plural',
          {
            '=0': 'niemand eine Kiste',
            one: [['v1'], ' eine Kiste'],
            other: [
              ['v2'],
              ' ',
              0,
              ' Kisten zu ',
              ['v3', 'plural', forms(' Gramm', ' Gramm')],
            ],
          },
        ],
      ];
    case 'Price ':
      return ['Preis ', tree[3], ' oder ', tree[1]];
    case 'Cost ':
      return ['Kosten ', tree[1]];
    case 'Ratio ':
      return ['Anteil ', tree[3], ' oder ', tree[1]];
    case 'Date ':
      return ['Um ', tree[3], ' am ', tree[1]];
    case 'Ready ':
      return [['v1'], ' bereit ', ['v0']];
    case 'Delete project ':
      return ['Projekt ', tree[1], ' löschen'];
    case 'Archive project ':
      return ['Projekt ', tree[1], ' archivieren'];
    case 'Distance ':
      return ['Entfernung ', tree[1]];
    case 'Audience ':
      return ['Publikum ', tree[1]];
    case 'See ':
      return [tree[1], ' ansehen.'];
    case 'Pay ':
      return ['Heute ', tree[1], ' bezahlen'];
    default:
      assert.fail('Unexpected extracted message ' + JSON.stringify(tree));
  }
}

function checkStaticWording({ gt, blood, run, read, write }) {
  const outputs = [
    'gt_generated.blood',
    'strings/en.json',
    'strings/en.metadata.json',
    'strings/de.json',
  ];
  const saved = outputs.map((name) => [name, read(name)]);
  function reject(original, expression, commands, reason = /literal|dynamic/i) {
    const offset = source.indexOf(original);
    assert(offset >= 0, 'Missing fixture source ' + original);
    const prefix = source.slice(0, offset).split('\n');
    const location = `main.blood (${prefix.length}:${prefix.at(-1).length + 1})`;
    write(
      'main.blood',
      source.replace(original, () => expression)
    );
    for (const args of commands) {
      const output = gt(args, reason);
      assert(output.includes(location), `Expected ${location} in ${output}`);
      for (const [name, body] of saved)
        assert.equal(read(name), body, args[0] + ' changed ' + name);
    }
  }

  // Blood accepts a runtime str here. All GT entry points must reject it at the same location.
  const branch = 't.part"$name packed one box"';
  reject(
    branch,
    'name.clone()',
    [
      ['validate'],
      ['generate', '--source-only', '--metadata'],
      ['blood'],
      ['blood', '--check'],
      [
        'translate',
        '--dry-run',
        '--branch',
        'main',
        '--disable-branch-detection',
      ],
    ],
    /literal.*t\.part/is
  );
  run(blood, ['check']);
  reject(branch, '"$name packed one box"', [['validate']], /t\.part/);
  for (const [original, expression] of [
    ['"USD"', 't.locale()'],
    ['"kilometer"', 't.locale()'],
    ['"short"', 't.locale()'],
    ['"Delete"', 'name.clone()'],
    ['"Invoice payments"', 'context_text'],
    ['"See <guide>{topic}</guide>."', 'template_text'],
  ])
    reject(original, expression, [['blood', '--check']]);
  for (const [option, reason] of [
    ['context: ""', /context must be a nonempty string literal/],
    [
      'max_chars: 9007199254740992',
      /max_chars must be a positive safe integer/,
    ],
  ]) {
    write('main.blood', source.replace('context: "Invoice payments"', option));
    gt(['validate'], /literal/);
    run(blood, ['check'], reason);
  }
  console.log(
    'Literal wording, formatting, derived text and metadata checked without changing catalogs ✓'
  );
}

export function testStrings(context) {
  const { gt, blood, run, read, write, json } = context;
  const files = [
    'main.blood',
    'inbox_tests.blood',
    'gt.config.json',
    'gt_generated.blood',
  ];
  const saved = files.map((name) => [name, read(name)]);
  try {
    write('main.blood', source);
    write('inbox_tests.blood', 'namespace desk\n');
    write(
      'gt.config.json',
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['de'],
        src: ['main.blood'],
        files: { gt: { output: 'strings/[locale].json' } },
      })
    );
    gt(['validate']);
    gt(['generate', '--source-only', '--metadata']);
    const entries = Object.entries(json('strings/en.json'));
    assert(
      Object.values(json('strings/en.metadata.json')).some(
        (entry) => entry.context === 'Invoice payments'
      )
    );
    // Both "Cost" tags share the same translatable text and retain their own currency.
    assert.equal(entries.length, 16);
    assert.equal(entries.filter(([, tree]) => tree[0] === 'Cost ').length, 1);
    const translated = entries.map(([hash, tree]) => [hash, german(tree)]);
    write('strings/de.json', JSON.stringify(Object.fromEntries(translated)));
    gt(['blood', '--strict']);
    gt(['blood', '--strict', '--check']);
    run(blood, ['check']);
    run(blood, ['test', '--release', '-k', 'tagged strings with counts']);

    // Change each call in the application, keeping the generated SDK unchanged.
    for (const [original, invalid, error] of [
      ['t.Plural { n,', 't.Plural { n: "two",', /i64/],
      ['t.Plural { n,', 't.Plural {', /missing_struct_field: n/],
      [', other: t.part"${t.COUNT} items"', '', /missing_struct_field: other/],
      [
        'one: t.part"${t.COUNT} item"',
        'onee: t.part"${t.COUNT} item"',
        /extra_struct_field: onee/,
      ],
      [
        'one: t.part"$name packed one box"',
        'one: false',
        /Branch.*bool|bool.*Branch/,
      ],
      ['t.Ordinal { n,', 't.Ordinal { n: "two",', /i64/],
      ['t.Fractional { n,', 't.Fractional { n: "two",', /f64/],
      ['n: mass,', 'n: room,', /f64/],
      ['t.currency(price,', 't.currency("free",', /f64/],
      ['t.num(x)', 't.num(false)', /f64/],
      ['t.unit(x,', 't.unit("one",', /f64/],
      ['t.date(ms,', 't.date(1.25,', /i64/],
      ['t.time(ms)', 't.time("noon")', /i64/],
      ['Ready $ok', 'Ready ${InboxValue {}}', /Part/],
      ['Ready $ok', 'Ready ${t.COUNT}', /type_mismatch[\s\S]*t\.COUNT/],
    ]) {
      const bad = source.replace(original, invalid);
      assert.notEqual(bad, source);
      write('main.blood', bad + '\nstruct InboxValue {}\n');
      run(blood, ['check'], error);
    }

    checkStaticWording(context);

    write('main.blood', source + mixed);
    gt(['blood']);
    run(blood, [
      'test',
      '--release',
      '-k',
      'mixed branches and empty fragments',
    ]);
    console.log(
      'Tagged interpolation, mixed and nested choices, localized formats and type errors ✓'
    );
    if (context.cloud) cloudStrings(context);
  } finally {
    for (const [name, body] of saved) write(name, body);
  }
}

// Reuse the fixture with real translations. Check values independently of wording.
function cloudStrings({ gt, blood, run, write, json, bytes, remove }) {
  const config = {
    defaultLocale: 'en',
    locales: ['es'],
    src: ['main.blood'],
    files: { gt: { output: 'strings/[locale].json' } },
  };
  const test = `
test "cloud strings preserve typed values" {
    provide { t.Intl } {
        t.set_locale("es-MX")
        check_cloud_values()
    }
}

priv fn check_cloud_values() needs { t.Intl } {
    assert status(-1) != "Status unknown"
    assert status(42) != status(-1)
    assert place(24).contains("24")
    assert weight(1.25).contains("1,25")
    let report_text = report("Ada", 3, "Atlas")
    assert report_text.contains("Ada")
    assert report_text.contains("Atlas")
    assert report_text.contains("3")
    assert report_text != "Report Ada has 3 files in Atlas"
    let empty = detail("Jo", 0, 1.0, "room-00")
    assert empty.contains("room-00")
    assert !empty.contains("Jo")
    assert detail("Jo", 1, 1.0, "A").contains("Jo")
    let batch = detail("Sam", 4, 1.25, "room-07")
    assert batch.contains("Sam")
    assert batch.contains("4")
    assert batch.contains("1,25")
    assert batch.contains("room-07")
    assert cost(12.5, true).contains(gt.currency("es", 12.5, "USD"))
    assert cost(12.5, false).contains(gt.currency("es", 12.5, "EUR"))
    assert price_pair(12.5).contains("12,50")
    assert ratio(0.25).contains("0,25")
    assert ratio(0.25).contains("25")
    let ms = 1712312345678i64
    assert schedule(ms).contains(gt.datetime("es", ms, "date", "short", ""))
    assert schedule(ms).contains(gt.datetime("es", ms, "time", "medium", ""))
    assert info(true, 17).contains("17")
    assert modify(true, "Atlas").contains("Atlas")
    assert modify(true, "Atlas") != modify(false, "Atlas")
    assert modify(false, "Atlas") != "Delete project Atlas"
    assert distance(1.25).contains("1,25")
    assert audience(12000.0).contains("12")
    assert t.due(amount: 12.5).contains("12,50")
    let guide: gt.Interactive<Action> = t.more_links(topic: "GT", guide: .Open)
    assert guide.message.plain().contains("GT")
    assert guide.actions[0].msg == .Open
}
`;
  write('main.blood', source + test);
  write('gt.config.json', JSON.stringify(config));
  const flags = ['--branch', 'main', '--disable-branch-detection'];
  gt(['translate', ...flags, '--force', '--timeout', '300']);
  gt(['blood', '--strict', '--check']);
  const translations = json('strings/es.json');
  for (const hash of Object.keys(json('strings/en.json')))
    assert(Object.hasOwn(translations, hash));
  run(blood, ['test', '--release', '-k', 'cloud strings']);
  remove('strings/es.json');
  remove('gt_generated.blood');
  // Translate writes the requested version into the config. Preserve it on download.
  write(
    'gt.config.json',
    JSON.stringify({
      ...json('gt.config.json'),
      blood: { mode: 'packs', directory: 'strings/packs' },
    })
  );
  gt(['download', ...flags, '--force-download']);
  assert.deepEqual(json('strings/es.json'), translations);
  gt(['blood', '--strict', '--check']);
  const packed = bytes('strings/packs/es/common.gtpack');
  write(
    'main.blood',
    source +
      test.replace(
        '        check_cloud_values()',
        `        let catalog = t.catalog(t.locale())
        let pack: Vec<u8> = [${packed.join(',')}]
        assert catalog.load("common", pack)
        provide { t.Packs(catalog) } { check_cloud_values() }`
      )
  );
  run(blood, ['test', '--release', '-k', 'cloud strings']);
  console.log(
    'Cloud strings, typed formatting and nested choices in embedded and packed catalogs ✓'
  );
}
