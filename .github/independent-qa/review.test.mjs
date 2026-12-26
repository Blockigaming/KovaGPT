import test from 'node:test'
import assert from 'node:assert/strict'
import {unresolved} from './review.mjs'
const target=['#a']
const match=[target,'passes','color-contrast']
const pending=follow=>unresolved({incomplete:[['color-contrast',[{target}]]],follow})
test('only a unique successful recheck of the same rule and target resolves a finding',()=>{
 assert.equal(pending([match]),false)
 for(const follow of [[],[match,match],[[target,'incomplete',match[2]]],[[target,'violations',match[2]]],[[target,'passes','link-in-text-block']],[[['#b'],'passes',match[2]]]])assert.equal(pending(follow),true)
})
