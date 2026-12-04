import base from './packages/config/eslint/base.js';
import boundaries from './packages/config/eslint/boundaries.js';
import webNavigation from './packages/config/eslint/web-navigation.js';

export default [...base, ...boundaries, ...webNavigation];
