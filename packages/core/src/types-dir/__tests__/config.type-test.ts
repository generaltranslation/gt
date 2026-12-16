import type {
  CustomMapping,
  GTConfig,
  GTParsingFlags,
  LocaleConfig,
} from '../../index.js';

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <
    Value,
  >() => Value extends Right ? 1 : 2
    ? true
    : false;
type Expect<Value extends true> = Value;

type VueCompilerOptions = NonNullable<GTParsingFlags['vueCompilerOptions']>;
type ExpectedVueCompilerOptions = {
  whitespace?: 'condense' | 'preserve';
  delimiters?: [string, string];
};

type _VueCompilerOptionsMatch = Expect<
  Equal<VueCompilerOptions, ExpectedVueCompilerOptions>
>;

type _CustomMappingMatch = Expect<
  Equal<NonNullable<LocaleConfig['customMapping']>, CustomMapping>
>;
type _CustomMappingKeys = Expect<Equal<keyof CustomMapping, string>>;
declare const customMapping: CustomMapping;
// @ts-expect-error a custom mapping is read-only
customMapping.fr = 'French';

const validConfig = {
  defaultLocale: 'en',
  files: {
    gt: {
      parsingFlags: {
        viteConfigPath: 'vite.config.ts',
        vueCompilerOptions: {
          whitespace: 'preserve',
          delimiters: ['[[', ']]'],
        },
      },
    },
  },
} satisfies GTConfig;

const invalidWhitespace: GTConfig = {
  defaultLocale: 'en',
  files: {
    gt: {
      parsingFlags: {
        vueCompilerOptions: {
          // @ts-expect-error Vue only accepts its two documented modes.
          whitespace: 'collapse',
        },
      },
    },
  },
};

const invalidViteConfigPath: GTConfig = {
  defaultLocale: 'en',
  files: {
    gt: {
      parsingFlags: {
        // @ts-expect-error Vite config paths must be strings.
        viteConfigPath: 42,
      },
    },
  },
};

const invalidDelimiters: GTConfig = {
  defaultLocale: 'en',
  files: {
    gt: {
      parsingFlags: {
        vueCompilerOptions: {
          // @ts-expect-error Vue delimiters are exactly an opening/closing pair.
          delimiters: ['[['],
        },
      },
    },
  },
};

// Model providers are the API's values. `satisfies` narrows an object literal,
// but not a JSON import, whose values are already widened to string.
const validModelProvider = {
  defaultLocale: 'en',
  modelProvider: 'OPENAI',
} satisfies GTConfig;
const fromJson: { defaultLocale: string; modelProvider: string } = {
  defaultLocale: 'en',
  modelProvider: 'OPENAI',
};
// @ts-expect-error A JSON import's string is not a ModelProvider.
void (fromJson satisfies GTConfig);
const invalidModelProvider: GTConfig = {
  defaultLocale: 'en',
  // @ts-expect-error Lowercase providers are not API values.
  modelProvider: 'openai',
};

// customMapping objects are locale properties, as in the format package.
const validCustomMapping = {
  defaultLocale: 'en',
  customMapping: { cn: { code: 'zh', name: undefined } },
} satisfies GTConfig;
const invalidCustomMapping: GTConfig = {
  defaultLocale: 'en',
  // @ts-expect-error `cdoe` is not a locale property.
  customMapping: { cn: { cdoe: 'zh' } },
};

void validConfig;
void validCustomMapping;
void invalidCustomMapping;
void validModelProvider;
void invalidModelProvider;
void invalidWhitespace;
void invalidViteConfigPath;
void invalidDelimiters;
