import { mountApp } from './ui/app';
import { defaultDeps } from './ui/deps';
import { dismissCurtain } from './ui/curtain';

const appRoot = document.getElementById('app');
if (appRoot) {
  mountApp(appRoot, defaultDeps());
  dismissCurtain();
} else {
  dismissCurtain();
  throw new Error('WAY BACK could not find #app');
}
