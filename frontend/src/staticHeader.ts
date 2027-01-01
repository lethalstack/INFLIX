import './touch-fields.css';
import { trackHeader } from './siteScroll';

const bar = document.querySelector<HTMLElement>('.site-bar');
if (bar) trackHeader(bar);
