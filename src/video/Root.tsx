import {Composition} from 'remotion';
import {CoffeeFilm} from './CoffeeFilm';
export const RemotionRoot=()=> <Composition id="CoffeeFilm" component={CoffeeFilm} width={1080} height={1920} fps={30} durationInFrames={600} defaultProps={{title:'咖啡日常',scenes:[{duration:20,caption:'从一杯咖啡开始',src:'',kind:'image'}]}} calculateMetadata={({props})=>({durationInFrames:Math.max(1,Math.round(props.scenes.reduce((sum,s)=>sum+s.duration,0)*30))})}/>;
