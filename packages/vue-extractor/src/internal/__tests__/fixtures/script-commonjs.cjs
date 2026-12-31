const { msg, useGT } = require('gt-vue');

msg('CommonJS message');
const t = useGT();
module.exports = t`CommonJS translation`;
