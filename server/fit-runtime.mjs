// The FIT SDK reserves 500 MiB by default. Workers reject this before writing
// a single byte. Even a full day of one-second samples fits comfortably in 16 MiB.
import {readFileSync,writeFileSync} from 'node:fs'
const path=new URL('./node_modules/@garmin/fitsdk/src/output-stream.js',import.meta.url)
const original=readFileSync(path,'utf8')
const reduced='const MAX_BYTE_LENGTH = ONE_MEGABYTE * 16;'
const code=original.replace('const MAX_BYTE_LENGTH = FIVE_HUNDRED_MEGABYTES;',reduced)
if(!code.includes(reduced))throw Error('Review FIT stream capacity for this SDK version')
if(original!==code)writeFileSync(path,code)
