import './main';
import { initInstall } from './ui/install';

if (import.meta.env.PROD) initInstall();
