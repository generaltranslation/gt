import React from 'react';
import { Badge, Box, Card, Flex, Spinner, Stack, Text } from '@sanity/ui';
import { useSchema, type SanityDocument } from 'sanity';
import { Preview } from 'sanity/_dangerously_use_private_internals_that_do_not_follow_semver/lazy';
import { useIntentLink } from 'sanity/router';
import { LanguageStatus } from '../shared/LanguageStatus';
import { resolveLanguageStatusState } from '../../utils/languageStatusState';
import { useTranslations } from '../TranslationsProvider';
import {
  createTranslationStatusKey,
  getDocumentPublishedId,
} from '../../utils/documentIds';

const DocumentRow: React.FC<{ document: SanityDocument }> = ({ document }) => {
  const {
    translationStatuses,
    pendingTranslations,
    importingTranslations,
    downloadStatus,
    importedTranslations,
    handleImportDocument,
    branchId,
    getVersionId,
    getTargetLocales,
  } = useTranslations();

  const schema = useSchema();
  const schemaType = schema.get(document._type);
  const publishedId = getDocumentPublishedId(document);

  const editLink = useIntentLink({
    intent: 'edit',
    params: { id: publishedId, type: document._type },
  });

  const enabledLocales = getTargetLocales(document).filter(
    (locale) => locale.enabled !== false
  );

  return (
    <Card border radius={3} overflow='hidden'>
      <Card
        as='a'
        href={editLink.href}
        onClick={editLink.onClick}
        padding={2}
        radius={0}
        borderBottom
        style={{ textDecoration: 'none', color: 'inherit' }}
        title='Open document'
      >
        <Flex align='center' gap={3}>
          <Box flex={1}>
            {schemaType ? (
              <Preview value={document} schemaType={schemaType} />
            ) : (
              <Text weight='semibold' size={1}>
                {publishedId}
              </Text>
            )}
          </Box>
          <Badge fontSize={0} radius={2}>
            {schemaType?.title ?? document._type}
          </Badge>
        </Flex>
      </Card>

      <Box paddingY={1}>
        {enabledLocales.length > 0 ? (
          <Stack gap={1}>
            {enabledLocales.map((locale) => {
              const versionId = getVersionId(document);
              const key = createTranslationStatusKey(
                branchId,
                publishedId,
                versionId,
                locale.localeId
              );
              const status = translationStatuses.get(key);
              const isDownloaded = downloadStatus.downloaded.has(key);
              const isImported = importedTranslations.has(key);

              return (
                <LanguageStatus
                  key={`${document._id}-${versionId}-${locale.localeId}`}
                  localeId={locale.localeId}
                  state={resolveLanguageStatusState({
                    status,
                    isImported: isImported || isDownloaded,
                    isPending: pendingTranslations.has(key),
                  })}
                  isImporting={importingTranslations.has(key)}
                  importFile={async () => {
                    await handleImportDocument(
                      publishedId,
                      versionId,
                      locale.localeId
                    );
                  }}
                />
              );
            })}
          </Stack>
        ) : (
          <Box padding={3}>
            <Text size={1} muted>
              No locales configured
            </Text>
          </Box>
        )}
      </Box>
    </Card>
  );
};

export const TranslationsTable: React.FC = () => {
  const { documents, loadingDocuments } = useTranslations();

  if (loadingDocuments) {
    return (
      <Flex align='center' justify='center' padding={4}>
        <Spinner />
      </Flex>
    );
  }

  return (
    <Box style={{ maxHeight: '60vh', overflowY: 'auto' }}>
      <Stack gap={2}>
        {documents.map((document) => (
          <DocumentRow key={document._id} document={document} />
        ))}
      </Stack>
    </Box>
  );
};
