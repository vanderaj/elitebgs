<!--
  Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
-->

<template>
  <div>
    <p>
      This policy explains what personal information Elite BGS collects, why, and what you can do about it. In short:
      you can use the whole website without an account, and an account holds only what Discord tells Elite BGS about you
      and the factions, systems and power you choose to follow. Elite BGS has no advertising and no analytics, does not
      track you, and never sells or shares your information.
    </p>

    <h3>Using the website without an account</h3>
    <ul>
      <li>
        <strong>Server logs.</strong> Like most websites, the server records each request: your IP address, the time,
        the page or API address requested, the response, and your browser's description of itself (its user agent). The
        logs are used to keep the website running and secure, and are permanently deleted after 4 weeks.
      </li>
      <li>
        <strong>Rate limits.</strong> To share the website fairly, the server counts requests from each IP address. The
        count is held in memory, for a minute (15 minutes for logging in and account changes), and is not stored.
      </li>
      <li>
        <strong>Your browser.</strong> Your choice of light or dark theme, and whether you have dismissed the cookie
        notice, are kept in your browser's local storage. They are never sent to the server.
      </li>
    </ul>

    <h3>Logging in</h3>
    <p>
      Elite BGS has no passwords: you log in with your Discord account. Elite BGS asks Discord only for your basic
      profile (Discord's <code>identify</code> permission), never for your email address, servers or messages. It
      stores:
    </p>
    <ul>
      <li>your Discord user ID, user name, discriminator and avatar;</li>
      <li>your access level on Elite BGS (normal user or administrator);</li>
      <li>the factions, systems and stations you choose to monitor;</li>
      <li>the PowerPlay power you pledge to, and the factions your squadron supports or works against;</li>
      <li>
        the installation owners you set, with when you set them, so that administrators can find and undo a wrong one.
      </li>
    </ul>
    <p>
      Only you can see what you monitor and your squadron's factions; administrators can see your account to manage it.
      Others see the owners you set, but not that you set them: the site says only that a commander did.
    </p>
    <p>
      While you are logged in, your browser holds one cookie, which keeps you logged in for up to 7 days. The cookie
      can't be read by scripts on the page, is sent only over HTTPS, and it identifies a session record on the server
      that holds your Discord user ID. Logging out ends the session.
    </p>
    <p>
      When you log in for the first time, your Discord user ID may be posted in a staff channel of the Elite BGS Discord
      server, so that its administrators know about new users.
    </p>

    <h3>Crash reports</h3>
    <p>
      If this website has error reporting turned on, details of errors are sent to
      <a href="https://www.bugsnag.com/" target="_blank" rel="noopener noreferrer">Bugsnag</a>, so they can be fixed. A
      report describes the error, the page or request, and your browser and device, and may include your IP address.
      Cookies, passwords and other secrets are removed from reports before they are sent.
    </p>

    <h3>Game data</h3>
    <p>
      The background simulation data on Elite BGS comes from
      <a href="https://github.com/EDCD/EDDN" target="_blank" rel="noopener noreferrer">EDDN</a>. Elite BGS keeps the
      information about factions, systems and stations, and does not keep who sent it.
    </p>

    <h3>Your choices</h3>
    <ul>
      <li>
        You can delete your account from your profile. Its record, including what you monitor, is removed, and you are
        logged out on every device.
      </li>
      <li>
        For anything else, such as a copy of what Elite BGS holds about you, ask on the Discord server linked from the
        <router-link :to="{ name: 'about' }">About</router-link> page.
      </li>
      <li>You can block cookies in your browser. The website still works, but you won't be able to log in.</li>
    </ul>

    <h3>Children</h3>
    <p>
      An account needs a Discord account, so Discord's own rules for children apply, including its minimum age (13, or
      older in some countries). See Discord's
      <a href="https://discord.com/terms" target="_blank" rel="noopener noreferrer">terms of service</a> and
      <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>. Elite BGS
      doesn't ask for anyone's age and isn't aimed at children.
    </p>

    <h3>Changes</h3>
    <p>Any change to this policy will be made on this page.</p>
  </div>
</template>
