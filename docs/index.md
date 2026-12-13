---
title: Turn tickets into reviewed code.
description: Route the right skills from ticket to plan, code, and review, automate the delivery loop, and keep the final say on merge.
head:
  - tag: title
    content: Agent Workflows - turn tickets into reviewed code
  - tag: meta
    attrs:
      property: og:image
      content: https://cyrilichti.github.io/agent-workflows/readme-lifecycle.svg
  - tag: meta
    attrs:
      property: og:image:width
      content: "1640"
  - tag: meta
    attrs:
      property: og:image:height
      content: "460"
  - tag: meta
    attrs:
      name: twitter:image
      content: https://cyrilichti.github.io/agent-workflows/readme-lifecycle.svg
template: splash
editUrl: false
hero:
  layout: media-left
  title: Turn tickets into reviewed code.
  tagline: Watch ready, planned tickets move through implementation, checks, review, and correction until each increment awaits your merge decision.
  image:
    html: |-
      <section class="hero-use-cases" aria-label="Agent Workflows delivery modes" data-hero-use-cases>
        <noscript><style>.hero-use-cases__panel { opacity: 1; }</style></noscript>
        <div class="hero-use-cases__tabs" role="tablist" aria-label="Choose a delivery mode">
          <button id="hero-orchestrated-tab" type="button" role="tab" aria-selected="true" aria-controls="hero-orchestrated-panel" data-hero-use-tab>Autonomous delivery orchestration</button>
          <button id="hero-agent-tab" type="button" role="tab" aria-selected="false" aria-controls="hero-agent-panel" tabindex="-1" data-hero-use-tab>Work with your agent</button>
        </div>
        <div id="hero-agent-panel" class="hero-use-cases__panel" role="tabpanel" aria-labelledby="hero-agent-tab" data-hero-use-panel data-hero-view="conversation" data-hero-tagline="Shape the ticket with your agent, approve the plan, and let delivery continue autonomously until reviewed code is ready for your merge decision." data-hero-link-label="Explore the delivery skills" data-hero-link-href="/agent-workflows/skills/" hidden>
          <section class="workflow-demo" aria-label="A ticket-to-merge conversation demo" data-workflow-demo>
        <div class="workflow-demo__bar">
          <span class="workflow-demo__lights" aria-hidden="true"><i></i><i></i><i></i></span>
          <span>agent-workflows / demo</span>
          <span class="workflow-demo__status">scripted</span>
        </div>
        <div class="workflow-demo__scenes">
          <article class="workflow-demo__scene" data-demo-scene>
            <p class="workflow-demo__phase">01 / Shape the request</p>
            <div class="workflow-demo__message workflow-demo__message--user"><b>You</b><p data-demo-typing>I want to create a ticket for AI search.</p></div>
            <div class="workflow-demo__message workflow-demo__message--agent" data-demo-answer><b>Agent</b><p>Who needs to search, and what should they be able to find? That will help us define success.</p></div>
            <div class="workflow-demo__behind" data-demo-behind><h3>Behind the scenes</h3><ul>
              <li><span>Delivery skill</span><p><a class="workflow-demo__workflow" href="/agent-workflows/skills/write/">/write</a> guides the ticket conversation.</p></li>
              <li><span>Specialized skill</span><p>One best fit at a time: <span class="workflow-demo__skill-list"><a class="workflow-demo__skill workflow-demo__skill--active" href="https://github.com/addyosmani/agent-skills/tree/main/skills/idea-refine">idea-refine</a><a class="workflow-demo__skill" href="https://github.com/addyosmani/agent-skills/tree/main/skills/interview-me">interview-me</a><a class="workflow-demo__skill" href="https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling">grilling</a><a class="workflow-demo__skill" href="https://github.com/mattpocock/skills/tree/main/skills/engineering/to-spec">to-spec</a></span></p></li>
            </ul></div>
          </article>
          <article class="workflow-demo__scene" data-demo-scene>
            <p class="workflow-demo__phase">02 / Save and plan</p>
            <div class="workflow-demo__message workflow-demo__message--user"><b>You</b><p data-demo-typing>People need to find answers in our docs. That ticket looks right; save it and plan the work.</p></div>
            <div class="workflow-demo__message workflow-demo__message--agent" data-demo-answer><b>Agent</b><p>The ticket is in Linear. I’ve prepared a plan with checks for the search experience. Do you approve it?</p></div>
            <div class="workflow-demo__behind" data-demo-behind><h3>Behind the scenes</h3><ul>
              <li><span>Integration</span><p>Linear receives the approved ticket.</p></li>
              <li><span>Delivery skill</span><p><a class="workflow-demo__workflow" href="/agent-workflows/skills/plan/">/plan</a> turns it into verifiable steps.</p></li>
              <li><span>Specialized skill</span><p><a class="workflow-demo__skill workflow-demo__skill--active" href="https://github.com/addyosmani/agent-skills/tree/main/skills/planning-and-task-breakdown">planning-and-task-breakdown</a> orders the work.</p></li>
              <li><span>Validation</span><p>Execution waits for your approval.</p></li>
            </ul></div>
          </article>
          <article class="workflow-demo__scene" data-demo-scene>
            <p class="workflow-demo__phase">03 / Build and check</p>
            <div class="workflow-demo__message workflow-demo__message--user"><b>You</b><p data-demo-typing>Approved. Go ahead.</p></div>
            <div class="workflow-demo__message workflow-demo__message--agent" data-demo-answer><b>Agent</b><p>I’m building the search and checking it against the plan. Then I’ll open a request for review.</p></div>
            <div class="workflow-demo__behind" data-demo-behind><h3>Behind the scenes</h3><ul>
              <li><span>Delivery skill</span><p><a class="workflow-demo__workflow" href="/agent-workflows/skills/work/">/work</a> implements the approved plan.</p></li>
              <li><span>Profile</span><p><code>ai-engineer</code> handles the search feature.</p></li>
              <li><span>Validation</span><p>Checks run before the request is prepared.</p></li>
              <li><span>Delivery skill</span><p><a class="workflow-demo__workflow" href="/agent-workflows/skills/ready/">/ready</a> prepares the request.</p></li>
            </ul></div>
          </article>
          <article class="workflow-demo__scene" data-demo-scene>
            <p class="workflow-demo__phase">04 / Review</p>
            <div class="workflow-demo__message workflow-demo__message--agent"><b>Agent</b><p data-demo-typing>The request is ready. I’ve reviewed it against the ticket and plan. No blocking findings remain; it’s ready for your merge decision.</p></div>
            <div class="workflow-demo__behind" data-demo-behind><h3>Behind the scenes</h3><ul>
              <li><span>Delivery skill</span><p><a class="workflow-demo__workflow" href="/agent-workflows/skills/inspect/">/inspect</a> reviews a specific request version.</p></li>
              <li><span>Profile</span><p><code>reviewer</code> checks for defects and gaps.</p></li>
              <li><span>Validation</span><p>The result is submitted for human review.</p></li>
            </ul></div>
          </article>
          <article class="workflow-demo__scene" data-demo-scene>
            <p class="workflow-demo__phase">05 / Merge and close</p>
            <div class="workflow-demo__message workflow-demo__message--user"><b>You</b><p data-demo-typing>Merge it.</p></div>
            <div class="workflow-demo__message workflow-demo__message--agent" data-demo-answer><b>Agent</b><p>Merged to main. The Linear ticket is now complete.</p></div>
            <div class="workflow-demo__behind" data-demo-behind><h3>Behind the scenes</h3><ul>
              <li><span>Delivery skill</span><p>Invoking <a class="workflow-demo__workflow" href="/agent-workflows/skills/done/">/done</a> authorizes the eligible merge and item completion.</p></li>
              <li><span>Integration</span><p>Linear records the completed ticket.</p></li>
            </ul></div>
          </article>
        </div>
          </section>
        </div>
        <div id="hero-orchestrated-panel" class="hero-use-cases__panel" role="tabpanel" aria-labelledby="hero-orchestrated-tab" data-hero-use-panel data-hero-view="orchestration" data-hero-tagline="Watch ready, planned tickets move through implementation, checks, review, and correction until each increment awaits your merge decision." data-hero-link-label="See orchestration setup" data-hero-link-href="/agent-workflows/orchestration/">
          <div id="autonomous-delivery" data-autonomous-delivery>
            <section class="aw-workshop" aria-label="Autonomous delivery orchestration">
              <svg class="aw-scene" role="img" aria-label="A flat white plan with dark lines enters an isometric conveyor. Build creates a white carton. Test gives it a warm kraft color. Review adds a green square with a white check mark to the top of the carton. Black LCD panels light up as the presses act. Finished increments land softly on the ground and fade away."></svg>
              <footer class="aw-controls"><div class="aw-playback" role="status" aria-live="polite" data-playing="true"><span class="aw-playback-dot" aria-hidden="true"></span><span class="aw-playback-label">Playing</span></div><button class="aw-pause" type="button" aria-pressed="false">Pause</button></footer>
            </section>
          </div>
        </div>
      </section>
  actions:
    - text: Install Agent Workflows
      link: /agent-workflows/installation/
      icon: right-arrow
    - text: See orchestration setup
      link: /agent-workflows/orchestration/
      icon: open-book
      variant: secondary
---

<div class="landing-page">
  <section class="landing-proof" aria-label="Product facts">
    <div><strong>10</strong><span>delivery skills</span></div>
    <div><strong>4</strong><span>provider integrations</span></div>
    <div><strong>34</strong><span>specialized skills</span></div>
  </section>

  <section class="landing-section landing-lifecycle" aria-labelledby="lifecycle-title">
    <p class="landing-eyebrow">One governed delivery chain</p>
    <h2 id="lifecycle-title">From ticket to merge, one continuous workflow.</h2>
    <p class="landing-lifecycle__intro">Shape the ticket with your agent and approve the plan. Then start delivery yourself or let an orchestrator select ready, planned work. Implementation, checks, and review continue autonomously until the change is ready for your merge decision.</p>
    <div class="delivery-map" role="img" aria-label="Agent Workflows lifecycle: shape a ticket with a person, approve the plan, trigger delivery either personally or through an orchestrator, loop through implementation, checks, review, and correction, then make a human merge decision.">
      <div class="delivery-map__stages">
        <article class="delivery-stage delivery-stage--assisted">
          <header><span>01</span><small>Assisted</small></header>
          <h3>Shape</h3>
          <code>/write · /refine</code>
        </article>
        <span class="delivery-connector" aria-hidden="true">→</span>
        <article class="delivery-stage delivery-stage--assisted delivery-stage--approval">
          <header><span>02</span><small>Human approval</small></header>
          <h3>Plan</h3>
          <code>/pick · /plan</code>
        </article>
        <span class="delivery-connector" aria-hidden="true">→</span>
        <div class="delivery-map__trigger">
          <div><small>Human or orchestrator</small><strong>Start</strong></div>
        </div>
        <span class="delivery-connector" aria-hidden="true">→</span>
        <div class="delivery-loop">
          <span class="delivery-loop__label">Autonomous delivery loop</span>
          <article class="delivery-stage delivery-stage--autonomous delivery-stage--deliver">
            <header><span>03</span><small>Autonomous</small></header>
            <h3>Deliver</h3>
            <code>/work · /ready</code>
          </article>
          <article class="delivery-stage delivery-stage--autonomous delivery-stage--review">
            <header><span>04</span><small>Autonomous</small></header>
            <h3>Review</h3>
            <code>/inspect</code>
          </article>
          <div class="delivery-loop__lines" aria-hidden="true"><span class="delivery-loop__line delivery-loop__line--forward"></span><span class="delivery-loop__line delivery-loop__line--return"></span></div>
        </div>
        <span class="delivery-connector" aria-hidden="true">→</span>
        <div class="delivery-map__merge">
          <span class="delivery-map__human-mark" aria-hidden="true"></span>
          <div><small>Human</small><strong>Merge</strong><code>/done</code></div>
        </div>
      </div>
    </div>
    <a class="landing-text-link" href="/agent-workflows/skills/">Explore all delivery skills <span aria-hidden="true">→</span></a>
  </section>

  <section class="landing-section landing-memory" aria-labelledby="memory-title">
    <div class="landing-memory__copy">
      <p class="landing-eyebrow">Project memory</p>
      <h2 id="memory-title">Stop repeating the same decisions.</h2>
      <p>Your team’s conventions and architecture decisions live in the repository. Agents consult them when planning and implementing work, so you don’t have to explain the same decisions on every ticket.</p>
      <p>The project also learns from day-to-day work. Agents capture recurring workflow problems in a feedback journal, and your team can turn selected entries into improvement tickets.</p>
      <a class="landing-text-link" href="/agent-workflows/skills/feedback/">Explore /feedback <span aria-hidden="true">→</span></a>
    </div>
    <img src="/agent-workflows/project-memory.png" alt="Isometric coding agent with two floppy disks labeled Guidelines and ADR." width="800" height="656" loading="lazy" decoding="async" />
  </section>

  <section class="landing-cta">
    <div>
      <p class="landing-eyebrow">Start with one command</p>
      <h2>Add a governed delivery workflow to your coding agent.</h2>
    </div>
    <div class="landing-cta__actions">
      <code>npx skills add cyrilichti/agent-workflows --skill agent-workflows</code>
      <a href="/agent-workflows/installation/">Installation guide <span aria-hidden="true">→</span></a>
    </div>
  </section>
</div>

<script src="/agent-workflows/workflow-demo.js" defer></script>
<script src="/agent-workflows/autonomous-delivery.js" defer></script>
