import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderTranslatedChildren } from '../renderPipeline.rsc';
import { addGTIdentifier } from '../../internal/addGTIdentifier';
import { Var } from '../../../components/variables/Var';

describe('renderTranslatedChildren', () => {
  it('renders a translated element paired with the untagged children of a variable', () => {
    const rendered = renderTranslatedChildren({
      source: addGTIdentifier(
        <Var>
          <b>hi</b>
        </Var>
      ),
      target: { i: 1, c: { i: 2, c: 'salut' } },
      locales: ['fr'],
    }) as React.ReactElement<{ children: React.ReactElement }>;

    expect(rendered.props.children.type).toBe('b');
    expect(rendered.props.children.props).toEqual({
      children: 'salut',
      'data-_gt': undefined,
    });
  });
});
