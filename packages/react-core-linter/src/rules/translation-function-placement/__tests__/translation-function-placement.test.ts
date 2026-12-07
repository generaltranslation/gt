import { RuleTester } from '@typescript-eslint/rule-tester';
import { translationFunctionPlacement } from '../index.js';

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const imports = `import { getGT, getLocale } from 'gt-tanstack-start';\n`;
const compatImports = `import { getTranslations } from 'gt-tanstack-start/compat';\n`;
const exported = `import { m, msg, t } from 'gt-react';\n`;
const inComponent = (name: 't' | 'm', source = 'gt-react') => ({
  messageId: 'exportedInComponent' as const,
  data: { name, hook: name === 't' ? 'useGT' : 'useMessages', source },
});
const atModuleScope = (name: 't' | 'm') => ({
  messageId: 'exportedAtModuleScope' as const,
  data: { name },
});

// Run at the top level: RuleTester registers its own tests, which vitest
// never runs when they are registered from inside another test.
ruleTester.run('translation-function-placement', translationFunctionPlacement, {
  valid: [
    // Route loaders, head data and server functions
    `${imports}
    export const Route = createFileRoute('/pricing')({
      loader: async () => ({ title: (await getGT())\`Pricing\` }),
      beforeLoad: () => { if (getLocale() === 'de') throw redirect({ to: '/' }); },
    });`,
    `${imports}
    const sendReceipt = createServerFn().handler(async () => {
      const t = await getGT();
      return t\`Your receipt\`;
    });`,
    `${imports}
    async function loadTitle() {
      return (await getGT())\`Pricing\`;
    }`,
    // An event handler inside a component runs after render
    `${imports}
    function SaveButton() {
      return <button onClick={async () => toast((await getGT())\`Saved\`)} />;
    }`,
    // useCallback stores its callback for later, like an event handler
    `${imports}
    function SaveButton() {
      const save = useCallback(async () => toast((await getGT())\`Saved\`), []);
      return <button onClick={save} />;
    }`,
    `import * as i18n from 'gt-tanstack-start';
    export const Route = createFileRoute('/')({
      loader: async () => (await i18n.getGT())\`Title\`,
    });`,
    `${compatImports}
    export const Route = createFileRoute('/')({
      loader: async () => (await getTranslations())('page.title'),
    });`,
    // Same names from other libraries, or not imported at all
    `import { getGT } from 'gt-node';
    const t = await getGT();`,
    `const t = await getGT();`,
    // An anonymous default export that doesn't render isn't a component
    `${imports}
    export default async function () {
      return (await getGT())\`Title\`;
    }`,
    // The state of useOptimistic is not called by React: a handler kept there runs on an event
    `${exported}
    function Send() {
      const [onClick] = useOptimistic(() => toast(m(saved)));
      return <button onClick={onClick} />;
    }`,
    // An event handler inside a render prop still runs on an event, wherever the element is made
    `${exported}
    const makeRows = () => (
      <Rows renderItem={(item) => <button onClick={() => toast(m(item.label))} />} />
    );`,
    // A tag saved from t() is fine where a t is
    `${exported}
    const nav = t({ context: 'nav' });
    export const title = () => nav\`Pricing\`;`,
    // A hook that keeps its callback for an event: a form action, a click outside
    `${exported}
    function Form() {
      const [, submit] = useActionState(async () => toast(m(msg('Saved'))), null);
      useOnClickOutside(ref, () => toast(t\`Closed\`));
      return <form action={submit} />;
    }`,
    // In a row of a list, the handler of an event
    `import { m } from 'gt-react-native';
    const List = () => (
      <FlatList renderItem={({ item }) => <Pressable onPress={() => toast(m(item.label))} />} />
    );`,
    // With a key, getLocale() reads what is saved under it
    `import { getLocale } from 'gt-react-native';
    const saved = getLocale({ localeStoreKey: 'saved-language' });
    const Setting = () => <Text>{getLocale({ localeStoreKey: 'saved-language' })}</Text>;
    const options = { localeStoreKey: 'saved-language' };
    const Other = () => (
      <Text>
        {getLocale(options)}
        {getLocale({ ...options })}
        {getLocale({ 'localeStoreKey': 'profile' } as const)}
      </Text>
    );`,
    // An instance field is set when the class is constructed
    `${exported}
    class Toast {
      title = m(msg('Saved'));
    }`,
    // The exported t and m, outside components: a function, an event handler, a listener
    `${exported}
    const saved = msg('Saved');
    export function notifySaved() {
      toast(m(saved));
      document.title = t\`Saved\`;
    }
    onLocaleChange(() => { document.title = t({ context: 'title' })\`Saved\`; });`,
    `${exported}
    function SaveButton() {
      const save = useCallback(() => toast(m('Saved')), []);
      return <button onClick={() => toast(t\`Saved\`)} onBlur={save} />;
    }`,
    // m passed on without being called, and the t and m of the hooks
    `${exported}
    import { useGT, useMessages } from 'gt-react';
    export const label = (resolve = m) => resolve('Save');
    function Save() {
      const t = useGT();
      const m = useMessages();
      return <p>{t\`Save\`}{m('Save')}</p>;
    }`,
    // An app set up with initializeGTSPA() reloads the page to change locale, so module scope and components are valid
    {
      code: `${exported}export const labels = [t\`Home\`, m(msg('Pricing'))];
      const Home = () => <p>{t\`Home\`}</p>;`,
      options: [{ spa: true }],
    },
    // gt-i18n is not a React package: a script renders after initializeGT()
    `import { initializeGT, t } from 'gt-i18n';
    await initializeGT(config);
    console.log(t\`Done\`);`,
    // gt-next's getters are server-only, and valid in async Server Components
    `import { getGT } from 'gt-next/server';
    import { getTranslations } from 'gt-next/compat/server';
    export default async function Page() {
      const d = await getTranslations();
      return <p>{(await getGT())\`Title\`}{d('page.title')}</p>;
    }`,
    // An operator that is not a method runs its callback later, when the stream emits
    `${exported}
    export const labels = events.pipe(map((event) => m(event.label)));`,
    // A function that is the starting value of reduce() is stored, not called
    `${exported}
    export const render = steps.reduce((next, step) => step(next), () => m('Done'));`,
    // useEffectEvent stores its callback for later, like useCallback
    `${exported}
    function Connection() {
      const onConnected = useEffectEvent(() => toast(m('Connected')));
      useEffect(() => connect(onConnected), []);
      return null;
    }`,
  ],
  invalid: [
    {
      code: `${exported}
      const title = msg('Pricing');
      function Pricing() {
        return <h1 title={t\`Pricing\`}>{m(title)}</h1>;
      }`,
      errors: [inComponent('t'), inComponent('m')],
    },
    {
      code: `${exported}
      function useTitle() {
        useEffect(() => { document.title = t({ context: 'title' })\`Pricing\`; }, []);
        return useMemo(() => m('Pricing'), []);
      }`,
      errors: [inComponent('t'), inComponent('m')],
    },
    {
      code: `import * as gt from 'gt-react-native';
      const Title = memo(() => <Text>{gt.t\`Pricing\`}{gt.m('Plans')}</Text>);`,
      errors: [
        inComponent('t', 'gt-react-native'),
        inComponent('m', 'gt-react-native'),
      ],
    },
    {
      code: `import { t as translate } from 'gt-react';
      export default function Page() {
        return <p>{translate\`Pricing\`}</p>;
      }`,
      errors: [inComponent('t')],
    },
    {
      code: `${exported}
      export const labels = [t\`Home\`, t({ context: 'nav' })\`Pricing\`];
      export const title = m(msg('Pricing'));`,
      errors: [atModuleScope('t'), atModuleScope('t'), atModuleScope('m')],
    },
    {
      // An array callback runs as part of the render, or of the module, around it.
      code: `${exported}
      function Nav({ items }) {
        return <ul>{items.map((item) => <li key={item.id}>{m(item.label)}</li>)}</ul>;
      }
      export const labels = [msg('Home'), msg('Pricing')].map((label) => m(label));`,
      errors: [inComponent('m'), atModuleScope('m')],
    },
    {
      // gt-next's getters are valid in an async component, not at module scope.
      code: `import { getTranslations } from 'gt-next/compat/server';
      import { getGT } from 'gt-next/server';
      import * as server from 'gt-next/server';
      export const d = await getTranslations();
      export const t = await getGT();
      export const locale = server.getLocale();`,
      errors: [
        { messageId: 'moduleScope', data: { name: 'getTranslations' } },
        { messageId: 'moduleScope', data: { name: 'getGT' } },
        { messageId: 'moduleScope', data: { name: 'getLocale' } },
      ],
    },
    {
      code: `${exported}
      function Nav({ items }) {
        return items.findIndex((item) => m(item.label) === 'Home');
      }`,
      errors: [inComponent('m')],
    },
    {
      // A render prop renders with the component that passes it.
      code: `import { m } from 'gt-react-native';
      const List = () => (
        <FlatList renderItem={({ item }) => <Text>{m(item.label)}</Text>} />
      );`,
      errors: [inComponent('m', 'gt-react-native')],
    },
    {
      // An async component renders on a server, where no hook can be called.
      code: `import { m } from 'gt-react';
      export default async function Page() {
        return <h1>{m(title)}</h1>;
      }`,
      errors: [
        {
          messageId: 'inAsyncComponent',
          data: {
            name: 'The exported m',
            hook: 'useMessages',
            source: 'gt-react',
          },
        },
      ],
    },
    {
      // A getter is no better there: the entry a Server Component gets from gt-react has none.
      code: `import { getGT } from 'gt-react';
      export default async function Page() {
        const t = await getGT();
        return <h1>{t\`Pricing\`}</h1>;
      }`,
      errors: [
        {
          messageId: 'inAsyncComponent',
          data: { name: 'getGT()', hook: 'useGT', source: 'gt-react' },
        },
      ],
    },
    {
      // React calls the callback of Children.map(), its second argument, during render.
      code: `${exported}
      const List = ({ children }) => (
        <ul>{Children.map(children, (child) => <li>{m(label)}{child}</li>)}</ul>
      );`,
      errors: [inComponent('m')],
    },
    {
      // The child of a context consumer is a render prop, whatever it returns.
      code: `${exported}
      const Title = () => <Labels.Consumer>{(labels) => m(labels.title)}</Labels.Consumer>;`,
      errors: [inComponent('m')],
    },
    {
      // A render prop of an element made at module scope still renders, later.
      code: `${exported}
      const rows = <Rows renderItem={(item) => <span>{m(item.label)}</span>} />;`,
      errors: [inComponent('m')],
    },
    {
      // So does one of an element that a helper makes.
      code: `${exported}
      function makeRows() {
        return <Rows renderItem={(item) => <span>{m(item.label)}</span>} />;
      }`,
      errors: [inComponent('m')],
    },
    {
      // Children of React under another name, and a consumer given its function as the children prop.
      code: `import { Children as ReactChildren } from 'react';
      ${exported}
      const List = ({ children }) => (
        <ul>{ReactChildren.map(children, (child) => <li>{m(label)}{child}</li>)}</ul>
      );
      const Title = () => <Labels.Consumer children={(labels) => m(labels.title)} />;
      // An array method takes its callback first, whatever the array is called.
      const Tree = ({ node }) => <ul>{node.Children.map((child) => <li>{m(child.label)}</li>)}</ul>;`,
      errors: [inComponent('m'), inComponent('m'), inComponent('m')],
    },
    {
      // A type assertion around the saved tag changes nothing.
      code: `${exported}
      const nav = t({ context: 'nav' })!;
      export const title = nav\`Pricing\`;`,
      errors: [atModuleScope('t')],
    },
    {
      // A tag saved from t({ ... }) is a t.
      code: `${exported}
      const nav = t({ context: 'nav' });
      export const title = nav\`Pricing\`;`,
      errors: [atModuleScope('t')],
    },
    {
      // The reducer of useOptimistic makes what the component renders.
      code: `${exported}
      function Thread() {
        const [label] = useOptimistic('', () => m(sending));
        return <p>{label}</p>;
      }`,
      errors: [inComponent('m')],
    },
    {
      // Without a key, getLocale() reads the locale on screen, and the name of a field is read with its class.
      code: `import { getLocale, m } from 'gt-react-native';
      const Setting = () => <Text>{getLocale({})}</Text>;
      export const first = getLocale({ localeStoreKey: undefined });
      class Model {
        [m(label)] = true;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-react-native',
          },
        },
        { messageId: 'moduleScope', data: { name: 'getLocale' } },
        { messageId: 'exportedAtModuleScope', data: { name: 'm' } },
      ],
    },
    {
      // A static field is set when the class is defined.
      code: `${exported}
      class Toast {
        static title = m(msg('Saved'));
      }`,
      errors: [{ messageId: 'exportedAtModuleScope', data: { name: 'm' } }],
    },
    {
      code: `import { getGT } from 'gt-react';
      function Pricing() {
        useEffect(() => { getGT().then(setGt); }, []);
        return null;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-react' },
        },
      ],
    },
    {
      // An explicitly configured /compat entry matches too.
      code: `${compatImports}const t = await getTranslations();`,
      options: [{ libs: ['gt-tanstack-start/compat'] }],
      errors: [{ messageId: 'moduleScope', data: { name: 'getTranslations' } }],
    },
    {
      code: `${compatImports}const t = await getTranslations();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getTranslations' } }],
    },
    {
      code: `${compatImports}
      function Page() {
        return <p>{use(getTranslations())('page.title')}</p>;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getTranslations',
            hook: 'useTranslations',
            source: 'gt-tanstack-start/compat',
          },
        },
      ],
    },
    {
      code: `import * as i18n from 'gt-tanstack-start';
      export const locale = i18n.getLocale();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getLocale' } }],
    },
    {
      code: `import { getEnableI18n } from 'gt-tanstack-start';
      function Status() {
        return <p>{String(getEnableI18n())}</p>;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getEnableI18n',
            hook: 'useEnableI18n',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `import * as i18n from 'gt-tanstack-start';
      function Page() {
        return <p>{i18n.getLocale()}</p>;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}export default (() => <p>{getLocale()}</p>) satisfies React.FC;`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}const Page = (() => <p>{getLocale()}</p>) as React.FC;`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}
      export default function () {
        return (<p>{getLocale()}</p>) as React.ReactNode;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}export const locale = (() => getLocale())();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getLocale' } }],
    },
    {
      code: `${imports}const t = await (async () => getGT())();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getGT' } }],
    },
    {
      code: `${imports}
      const Card = memo(function render() {
        return <p>{getLocale()}</p>;
      });`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}
      const Input = forwardRef(function render(props, ref) {
        return <input ref={ref} placeholder={getLocale()} />;
      });`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}
      export const Route = createFileRoute('/')({
        component: function render() {
          return <p>{getLocale()}</p>;
        },
      });`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}export default memo(() => use(getGT())\`Card\`);`,
      errors: [
        {
          messageId: 'inComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-tanstack-start' },
        },
      ],
    },
    {
      code: `${imports}export default () => <p>{getLocale()}</p>;`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}
      export default function () {
        const locale = getLocale();
        return locale ? <p>{locale}</p> : null;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}const t = await getGT();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getGT' } }],
    },
    {
      code: `${imports}export const locale = getLocale();`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getLocale' } }],
    },
    {
      code: `import { getGT as translator } from 'gt-tanstack-start';
      const title = translator().then((t) => t\`Pricing\`);`,
      errors: [{ messageId: 'moduleScope', data: { name: 'getGT' } }],
    },
    {
      code: `${imports}
      function Pricing() {
        const locale = getLocale();
        return <p>{locale}</p>;
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
    {
      code: `${imports}
      const Pricing = () => {
        useEffect(() => {
          getGT().then(setGt);
        }, []);
        return null;
      };`,
      errors: [
        {
          messageId: 'inComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-tanstack-start' },
        },
      ],
    },
    {
      code: `${imports}
      function useTitle() {
        return React.useMemo(() => getGT(), []);
      }`,
      errors: [
        {
          messageId: 'inComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-tanstack-start' },
        },
      ],
    },
    {
      code: `${imports}
      const Card = memo(function () {
        return use(getGT())\`Card\`;
      });`,
      errors: [
        {
          messageId: 'inComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-tanstack-start' },
        },
      ],
    },
    {
      code: `${imports}
      export const Route = createFileRoute('/')({
        component: () => <p>{getLocale()}</p>,
        pendingComponent: () => <p>{getLocale()}</p>,
      });`,
      errors: [
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
        {
          messageId: 'inComponent',
          data: {
            name: 'getLocale',
            hook: 'useLocale',
            source: 'gt-tanstack-start',
          },
        },
      ],
    },
  ],
});
