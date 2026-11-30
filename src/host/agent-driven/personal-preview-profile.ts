/** Full-length review proxy, with unchanged source frames/aspect and editable source.
 * Never used as the final export profile. Only exact even-pixel downscales. */
export function personalPreviewProfile(width:number,height:number){
 for(const divisor of [1,2,3,4,6,8]){
  const w=width/divisor,h=height/divisor;
  if(Number.isInteger(w)&&Number.isInteger(h)&&w>=16&&h>=16&&w%2===0&&h%2===0&&w<=960&&h<=540)return {width:w,height:h};
 }
 return {width,height};
}
