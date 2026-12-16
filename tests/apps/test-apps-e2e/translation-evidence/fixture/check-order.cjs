module.exports = function (source) {
  if (!this.resourcePath.endsWith('Card.jsx')) return source;
  if (this.getOptions().afterJsx) {
    if (!source.startsWith('// Transformed'))
      throw new Error('Expected the JSX transform before the broad rule');
    return source;
  }
  if (!source.includes('globalThis.GTE1_'))
    throw new Error('Expected evidence before the JSX transform');
  return '// Transformed\n' + source;
};
