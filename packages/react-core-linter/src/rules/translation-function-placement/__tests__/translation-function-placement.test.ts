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
const react = `import { getLocale } from 'gt-react';\n`;
const inComponent = (source = 'gt-react') => ({
  messageId: 'inComponent' as const,
  data: { name: 'getLocale', hook: 'useLocale', source },
});
const atModuleScope = {
  messageId: 'moduleScope' as const,
  data: { name: 'getLocale' },
};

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
    `${react}
    function Send() {
      const [onClick] = useOptimistic(() => track(getLocale()));
      return <button onClick={onClick} />;
    }`,
    // An event handler inside a render prop still runs on an event, wherever the element is made
    `${react}
    const makeRows = () => (
      <Rows renderItem={(item) => <button onClick={() => track(getLocale())} />} />
    );`,
    // A hook that keeps its callback for an event: a form action, a click outside
    `${react}
    function Form() {
      const [, submit] = useActionState(async () => track(getLocale()), null);
      useOnClickOutside(ref, () => track(getLocale()));
      return <form action={submit} />;
    }`,
    // In a row of a list, the handler of an event
    `import { getLocale } from 'gt-react-native';
    const List = () => (
      <FlatList renderItem={({ item }) => <Pressable onPress={() => track(getLocale())} />} />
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
    `${react}
    class Report {
      locale = getLocale();
    }`,
    // A getter passed on without being called
    `${react}
    export const read = (resolve = getLocale) => resolve();`,
    // gt-next's getters are server-only, and valid in async Server Components
    `import { getGT } from 'gt-next/server';
    import { getTranslations } from 'gt-next/compat/server';
    export default async function Page() {
      const d = await getTranslations();
      return <p>{(await getGT())\`Title\`}{d('page.title')}</p>;
    }`,
    // An operator that is not a method runs its callback later, when the stream emits
    `${react}
    export const locales = events.pipe(map(() => getLocale()));`,
    // A function that is the starting value of reduce() is stored, not called
    `${react}
    export const read = steps.reduce((next, step) => step(next), () => getLocale());`,
    // useEffectEvent stores its callback for later, like useCallback
    `${react}
    function Connection() {
      const onConnected = useEffectEvent(() => track(getLocale()));
      useEffect(() => connect(onConnected), []);
      return null;
    }`,
  ],
  invalid: [
    {
      code: `${react}
      function Pricing() {
        return <h1 lang={getLocale()}>Pricing</h1>;
      }`,
      errors: [inComponent()],
    },
    {
      code: `${react}
      function useLanguage() {
        useEffect(() => { document.documentElement.lang = getLocale(); }, []);
        return useMemo(() => getLocale(), []);
      }`,
      errors: [inComponent(), inComponent()],
    },
    {
      code: `import * as gt from 'gt-react-native';
      const Title = memo(() => <Text>{gt.getLocale()}</Text>);`,
      errors: [inComponent('gt-react-native')],
    },
    {
      code: `import { getLocale as readLocale } from 'gt-react';
      export default function Page() {
        return <p>{readLocale()}</p>;
      }`,
      errors: [inComponent()],
    },
    {
      // An array callback runs as part of the render, or of the module, around it.
      code: `${react}
      function Nav({ items }) {
        return <ul>{items.map((item) => <li key={item.id} lang={getLocale()}>{item.label}</li>)}</ul>;
      }
      export const locales = ['home', 'pricing'].map(() => getLocale());`,
      errors: [inComponent(), atModuleScope],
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
      code: `${react}
      function Nav({ items }) {
        return items.findIndex((item) => item.locale === getLocale());
      }`,
      errors: [inComponent()],
    },
    {
      // A render prop renders with the component that passes it.
      code: `import { getLocale } from 'gt-react-native';
      const List = () => (
        <FlatList renderItem={({ item }) => <Text>{getLocale()}</Text>} />
      );`,
      errors: [inComponent('gt-react-native')],
    },
    {
      // An async component renders on a server, where no hook can be called, and the entry a Server Component gets from gt-react has no getter.
      code: `import { getGT } from 'gt-react';
      export default async function Page() {
        const t = await getGT();
        return <h1>{t\`Pricing\`}</h1>;
      }`,
      errors: [
        {
          messageId: 'inAsyncComponent',
          data: { name: 'getGT', hook: 'useGT', source: 'gt-react' },
        },
      ],
    },
    {
      // React calls the callback of Children.map(), its second argument, during render.
      code: `${react}
      const List = ({ children }) => (
        <ul>{Children.map(children, (child) => <li lang={getLocale()}>{child}</li>)}</ul>
      );`,
      errors: [inComponent()],
    },
    {
      // The child of a context consumer is a render prop, whatever it returns.
      code: `${react}
      const Title = () => <Labels.Consumer>{(labels) => labels[getLocale()]}</Labels.Consumer>;`,
      errors: [inComponent()],
    },
    {
      // A render prop of an element made at module scope still renders, later.
      code: `${react}
      const rows = <Rows renderItem={(item) => <span lang={getLocale()}>{item.label}</span>} />;`,
      errors: [inComponent()],
    },
    {
      // So does one of an element that a helper makes.
      code: `${react}
      function makeRows() {
        return <Rows renderItem={(item) => <span lang={getLocale()}>{item.label}</span>} />;
      }`,
      errors: [inComponent()],
    },
    {
      // Children of React under another name, and a consumer given its function as the children prop.
      code: `import { Children as ReactChildren } from 'react';
      ${react}
      const List = ({ children }) => (
        <ul>{ReactChildren.map(children, (child) => <li lang={getLocale()}>{child}</li>)}</ul>
      );
      const Title = () => <Labels.Consumer children={(labels) => labels[getLocale()]} />;
      // An array method takes its callback first, whatever the array is called.
      const Tree = ({ node }) => <ul>{node.Children.map((child) => <li lang={getLocale()}>{child.label}</li>)}</ul>;`,
      errors: [inComponent(), inComponent(), inComponent()],
    },
    {
      // The reducer of useOptimistic makes what the component renders.
      code: `${react}
      function Thread() {
        const [locale] = useOptimistic('', () => getLocale());
        return <p>{locale}</p>;
      }`,
      errors: [inComponent()],
    },
    {
      // Without a key, getLocale() reads the locale on screen, and the name of a field is read with its class.
      code: `import { getLocale } from 'gt-react-native';
      const Setting = () => <Text>{getLocale({})}</Text>;
      export const first = getLocale({ localeStoreKey: undefined });
      class Model {
        [getLocale()] = true;
      }`,
      errors: [inComponent('gt-react-native'), atModuleScope, atModuleScope],
    },
    {
      // A static field is set when the class is defined.
      code: `${react}
      class Report {
        static locale = getLocale();
      }`,
      errors: [atModuleScope],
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
