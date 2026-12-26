import {describe,it,expect} from 'vitest';
import {HEAD_COLORS,contrast,nameColor} from '../lib/bird-colors';
describe('bird name colors',()=>{for(const key of Object.keys(HEAD_COLORS))it(`${key} passes text contrast in Wall and Dusk`,()=>{expect(contrast(nameColor(key),'#F0EEE7')).toBeGreaterThanOrEqual(4.7);expect(contrast(nameColor(key,true),'#4C393A')).toBeGreaterThanOrEqual(4.7);});});
