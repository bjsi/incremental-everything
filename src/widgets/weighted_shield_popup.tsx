import { renderWidget } from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import { withSuperLightGuard } from '../components/SuperLightGuard';
import { WeightedShieldPopup } from '../components/WeightedShieldPopupView';
import '../style.css';

renderWidget(withHoverTips(withSuperLightGuard(WeightedShieldPopup, 'Weighted Shield')));
