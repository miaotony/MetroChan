import { initApp } from './main';
import { initInstall } from './ui/install';
import { updateTrip } from './ui/update-trip';
import './styles/update.css';

const { stations, calendar } = initApp();
if (import.meta.env.PROD) initInstall(updateTrip(stations, calendar));
