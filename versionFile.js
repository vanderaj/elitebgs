/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

const path = require('path');
const fs = require('fs');

const appVersion = require('./package.json').version;

const frontendVersionFilePath = path.join(__dirname + '/frontend/version.js');
const backendVersionFilePath = path.join(__dirname + '/backend/version.js');
const eddnListenerVersionFilePath = path.join(__dirname + '/eddn_listener/version.js');
const guildBotVersionFilePath = path.join(__dirname + '/guild_bot/version.js');
const tickListenerVersionFilePath = path.join(__dirname + '/tick_listener/version.js');

// Replace only the version line, keeping each file's licence header
for (const file of [
  frontendVersionFilePath,
  backendVersionFilePath,
  eddnListenerVersionFilePath,
  guildBotVersionFilePath,
  tickListenerVersionFilePath
]) {
  const src = fs.readFileSync(file, 'utf8').replace(/^module\.exports = .*$/m, `module.exports = '${appVersion}'`);
  fs.writeFileSync(file, src);
}
