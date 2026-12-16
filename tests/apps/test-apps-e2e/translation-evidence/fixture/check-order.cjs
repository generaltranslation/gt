module.exports = function (source) {
  if (
    this.resourcePath.endsWith('Card.jsx') &&
    !source.includes('globalThis.GTE1_')
  )
    throw new Error('Expected evidence before the JSX transform');
  return '// Transformed\n' + source;
};
