# frozen_string_literal: true

require 'cgi'
require 'date'
require 'json'
require 'open3'

module SunrisePage
  extend self

  SOURCE = File.expand_path('../data/astronomy/sun-cities.json', __dir__)
  PRIMARY_CITIES = %w[vilnius kaunas klaipeda siauliai panevezys].freeze
  MOMENTS = [
    ['civilStart', 'Aušra', 'sun-civil-start'],
    ['sunrise', 'Saulėtekis', 'sun-rise-time'],
    ['noon', 'Vidurdienis', 'sun-noon-time'],
    ['sunset', 'Saulėlydis', 'sun-set-time'],
    ['civilEnd', 'Prieblandos pabaiga', 'sun-civil-end']
  ].freeze

  def icon(name, size = 28)
    %(<svg width="#{size}" height="#{size}" aria-hidden="true" focusable="false"><use href="/assets/visuals/solar-atlas.svg##{name}"></use></svg>)
  end

  def cities
    @cities ||= JSON.parse(File.read(SOURCE)).fetch('cities')
  end

  def city_readings
    @city_readings ||= begin
      payload, status = Open3.capture2('node', File.expand_path('../scripts/sunrise_readings.mjs', __dir__))
      raise 'Could not generate Lithuanian solar times' unless status.success?
      JSON.parse(payload)
    end
  end

  def options(cities, selected_id)
    cities.map do |city|
      id = city.fetch('id')
      selected = id == selected_id ? ' selected' : ''
      %(<option value="#{id}" data-lat="#{city.fetch('latitude')}" data-lon="#{city.fetch('longitude')}" data-locative="#{CGI.escapeHTML(city.fetch('locative'))}"#{selected}>#{CGI.escapeHTML(city.fetch('name'))}</option>)
    end.join
  end

  def metric(kind, label, value_id, note_id, value, caption = '')
    <<~HTML
      <article class="sun-metric sun-metric--#{kind}">
        <img class="sun-metric__icon" src="/assets/visuals/sun-metrics/#{kind}.svg" width="76" height="76" alt="" aria-hidden="true" decoding="async">
        <div><h2>#{label}</h2><strong id="#{value_id}">#{value}</strong><p id="#{note_id}">#{caption}</p></div>
      </article>
    HTML
  end

  def solar_time(value, instant, id: nil)
    attribute = id ? %( id="#{id}") : ''
    %(<time#{attribute} datetime="#{instant}">#{value}</time>)
  end

  def answer(city, row)
    place = CGI.escapeHTML(city.fetch('locative'))
    rise = solar_time(row.fetch('sunrise'), row.fetch('sunriseAt'), id: 'sun-answer-rise')
    set = solar_time(row.fetch('sunset'), row.fetch('sunsetAt'), id: 'sun-answer-set')
    dawn = solar_time(row.fetch('civilStart'), row.fetch('civilStartAt'), id: 'sun-answer-dawn')
    dusk = solar_time(row.fetch('civilEnd'), row.fetch('civilEndAt'), id: 'sun-answer-dusk')
    <<~HTML
      <section class="sun-panel sun-answer" aria-labelledby="sun-answer-title">
        <h2 id="sun-answer-title">Kada teka ir leidžiasi Saulė #{place}?</h2>
        <p class="sun-answer__line"><span id="sun-answer-today" hidden>Šiandien, </span><time id="sun-answer-date" datetime="#{row.fetch('date')}">#{row.fetch('label')}</time><span id="sun-answer-today-comma" hidden>,</span> <span id="sun-answer-city">#{place}</span> Saulė teka #{rise} val., o leidžiasi #{set} val.</p>
        <p class="sun-answer__note">Dienos trukmė <strong id="sun-answer-daylight">#{row.fetch('daylight')}</strong> Civilinė aušra prasideda #{dawn}, o vakaro prieblanda baigiasi #{dusk} Lietuvos laiku.</p>
      </section>
    HTML
  end

  def outlook(city, rows, comparison)
    place = CGI.escapeHTML(city.fetch('locative'))
    entries = rows.map do |row|
      date = solar_time(row.fetch('label'), row.fetch('date'))
      rise = solar_time(row.fetch('sunrise'), row.fetch('sunriseAt'))
      set = solar_time(row.fetch('sunset'), row.fetch('sunsetAt'))
      %(<tr><th scope="row">#{date}</th><td>#{rise}</td><td>#{set}</td><td>#{row.fetch('daylight')}</td></tr>)
    end.join("\n")
    <<~HTML
      <section class="sun-panel sun-week" aria-labelledby="sun-week-title">
        <h2 id="sun-week-title">Saulės laikų lentelė nuo pasirinktos datos</h2>
        <p id="sun-week-change"#{comparison.empty? ? ' hidden' : ''}>#{CGI.escapeHTML(comparison)}</p>
        <table class="data-table">
          <caption id="sun-week-caption">Saulės laikai #{place} · Lietuvos laiku</caption>
          <thead><tr><th scope="col">Data</th><th scope="col">Saulėtekis</th><th scope="col">Saulėlydis</th><th scope="col">Dienos trukmė</th></tr></thead>
          <tbody id="sun-week-rows">#{entries}</tbody>
        </table>
      </section>
    HTML
  end

  def city_links(entries)
    entries.map do |city|
      %(<a href="/saule/#{city.fetch('id')}/">#{CGI.escapeHTML(city.fetch('name'))}</a>)
    end.join("\n")
  end

  def seasonal_comparison(city, readings)
    location = CGI.escapeHTML(city.fetch('locative'))
    rows = readings.fetch('seasons').map do |day|
      %(<tr><th scope="row"><time datetime="#{day.fetch('day')}">#{day.fetch('label')}</time></th><td>#{day.fetch('rise')}</td><td>#{day.fetch('set')}</td><td>#{day.fetch('duration')}</td></tr>)
    end.join
    <<~HTML
      <section class="sun-panel sun-week" id="sezonu-palyginimas" aria-labelledby="sun-seasonal-title">
        <h2 id="sun-seasonal-title">Kiek skiriasi vasaros ir žiemos dienos #{location}?</h2>
        <p>Birželio 21 d. diena #{location} trunka <strong id="sun-season-gap">#{readings.fetch('seasonalDifference')} ilgiau</strong> nei gruodžio 21 d. Vasarą Saulė ir anksčiau teka, ir vėliau leidžiasi.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Sezoninis Saulės laikų palyginimas">
          <table class="data-table"><caption>Abiejų datų laikai Lietuvos laiku</caption>
            <thead><tr><th scope="col">Data</th><th scope="col">Saulėtekis</th><th scope="col">Saulėlydis</th><th scope="col">Dienos trukmė</th></tr></thead><tbody id="sun-season-days">#{rows}</tbody>
          </table>
        </div>
        <p>Laikai apskaičiuoti miesto atskaitos taškui ir lygiam horizontui. Rytiniam pasivaikščiojimui ar vakaro fotografijai pasirinkite tikrą išvykos datą viršuje ir patikrinkite debesuotumą <a id="sun-visit-weather" href="/orai/miestai/">miesto orų prognozėje</a>. <a href="/dienos-ilgumas/">Palyginkite dienos trukmę kituose Lietuvos miestuose</a>.</p>
      </section>
    HTML
  end

  def city_directory(primary, other, hub)
    other_links = if hub
      %(<details class="sun-cities__more"><summary>Visi #{cities.size} Lietuvos miestai</summary><div class="sun-cities__links">#{city_links(other)}</div></details>)
    else
      %(<a class="sun-cities__all" href="/saule/#saules-miestai">Visi #{cities.size} Lietuvos miestai</a>)
    end
    <<~HTML
      <nav id="saules-miestai" class="sun-panel sun-cities" aria-labelledby="sun-cities-title">
        <h2 id="sun-cities-title">Saulės laikai Lietuvos miestuose</h2>
        <div class="sun-cities__links">#{city_links(primary)}</div>
        #{other_links}
      </nav>
    HTML
  end

  def method_section(place)
    if place
      return '<p class="sun-method__sources"><a href="/saule/#sun-method-title">Kaip miesto koordinatės ir horizontas lemia Saulės laikus?</a></p>'
    end

    <<~HTML
      <section class="sun-panel sun-method" aria-labelledby="sun-method-title">
        <h2 id="sun-method-title">Kaip skaičiuojami Saulės laikai?</h2>
        <div class="sun-method__grid">
          <article><h3>Saulės padėtis ir kryptis</h3><p>Aukštį ir azimutą skaičiuojame pasirinktu momentu pagal miesto koordinates. Azimutas matuojamas nuo geografinės šiaurės. Saulės vidurdienis yra laikas, kai Saulė aukščiausiai virš horizonto.</p></article>
          <article><h3>Saulėtekis, saulėlydis ir prieblanda</h3><p>Saulė teka arba leidžiasi, kai jos viršutinis kraštas paliečia lygų horizontą. Skaičiuojant Saulės centro geometrinis aukštis tada yra apie −0,83°. Civilinės prieblandos riba yra −6°.</p></article>
          <article><h3>Laikas vietoje</h3><p>Valandos rodomos Lietuvos laiku, įskaitant vasaros laiką. Kalvos, pastatai, stebėjimo aukštis ir atmosferos refrakcija gali pakeisti matomą saulėtekio ar saulėlydžio laiką.</p></article>
          <article><h3>Miestų koordinatės</h3><p>Naudojami #{cities.size} miestų atskaitos taškai. Daugumai miestų naudojami apytiksliai ribų centrai iš VĮ Registrų centro Adresų registro rinkinio Nr. 1347 (CC BY 4.0). <a href="https://www.geoportal.lt/geoportal/atviri-duomenys">Lietuvos erdvinės informacijos portale</a> pateikiama prieiga prie registro erdvinių duomenų. Penkiems didiesiems miestams naudojamos <a href="https://www.geonames.org/export/">„GeoNames“ koordinatės (CC BY)</a>.</p></article>
        </div>
        <p class="sun-method__sources"><a href="https://aa.usno.navy.mil/faq/sun_approx">USNO Saulės koordinačių metodika</a> · <a href="https://aa.usno.navy.mil/faq/RST_defs">Horizontas ir prieblandos apibrėžimai</a></p>
      </section>
    HTML
  end

  def scenes
    @scenes ||= begin
      file = File.expand_path('../data/editorial/sun-scenes.psv', __dir__)
      rows = File.readlines(file, chomp: true).map { |line| line.split('|') }
      unless rows.map(&:first).sort == cities.map { |c| c.fetch('id') }.sort
        raise 'Each mapped city needs exactly one local scene'
      end
      rows.to_h do |row|
        id, period, angle, title, note, label, source = row
        unless row.size == 7 && %w[am pm].include?(period) && (1..59).cover?(Integer(angle)) &&
               title.end_with?('?') && !note.empty? && !label.empty? && source.start_with?('https://')
          raise "Invalid daylight field note for #{id}"
        end
        [id, { period: period, angle: angle, title: title, note: note, label: label, source: source }.freeze]
      end.freeze
    end
  end

  def light_window(city, week, local)
    example = scenes.fetch(city.fetch('id'))
    data = week.fetch('light')
    first_day = week.fetch('rows').first
    esc = ->(s) { CGI.escapeHTML(s.to_s) }
    frame = if local
              <<~HTML
                <h2 id="sun-photo-title">#{esc.call(example[:title])}</h2>
                <p>#{esc.call(example[:note])}</p>
                <a class="sun-local-source" href="#{esc.call(example[:source])}">#{esc.call(example[:label])}</a>
              HTML
            else
              <<~HTML
                <h2 id="sun-photo-title">Kada Saulė pakils virš stogų?</h2>
                <p>Už lango matomas stogas gali užstoti tiesioginius ryto spindulius. Jei jo kraštas yra 3 m aukščiau akių ir už 30 m nuo jūsų, pasirinkite 5,8° kampą. Ryto laiką naudokite žiūrėdami į rytų pusę, vakaro laiką į vakarų pusę. Abiem atvejais patikrinkite, ar stogas yra nurodyta kryptimi.</p>
                <a class="sun-local-source" href="#sun-method-title">Kaip skaičiuojama Saulės padėtis?</a>
              HTML
            end
    samples = [%w[first Ryte am], %w[last Vakare pm]].map do |key, title, period|
      row = data[key]
      time = row && row.fetch('time')
      heading = row ? "#{row.fetch('azimuth').to_s.tr('.', ',')}°" : ''
      <<~HTML
        <div class="sun-window__reading#{' sun-window__reading--focus' if local && period == example[:period]}" data-crossing="#{key}">
          <span>#{title}</span>
          <strong>#{time}</strong>
          <small>#{heading}</small>
          <small class="sun-window__offset">#{row && row.fetch('offset')}</small>
          <button type="button" data-sun-interactive hidden>Rodyti danguje</button>
        </div>
      HTML
    end.join
    missing = !data['first']
    max = data.fetch('max').round(1).to_s.tr('.', ',')
    <<~HTML
      <section class="sun-panel sun-window" id="sviesa" aria-labelledby="sun-photo-title">
        <div class="sun-window__story">#{frame}</div>
        <p class="sun-window__hint">Pirma ir paskutinė minutė, kai Saulės centras siekia pasirinktą aukštį arba yra aukščiau. Nurodytas Lietuvos laikas. Azimutas skaičiuojamas nuo tikrosios šiaurės pagal laikrodžio rodyklę. Skaičiuojama miesto atskaitos taškui, be atmosferos lūžio. Vietos reljefas ir debesys neįvertinti.</p>
        <div class="sun-window__tool">
          <h3 id="sun-window-location">Saulės aukštis #{esc.call(city.fetch('locative'))}</h3>
          <time id="sun-window-date" datetime="#{first_day.fetch('date')}">#{first_day.fetch('label')}</time>
          <div class="sun-window__select">
            <label for="sun-angle">Kampas virš horizonto (°)</label>
            <input type="number" id="sun-angle" min="0.1" max="89.9" step="0.1" inputmode="decimal" value="#{example[:angle]}" required disabled>
          </div>
          <details data-sun-interactive hidden class="sun-window__measure">
            <summary>Apskaičiuoti kampą pagal kliūtį</summary>
            <p>Įrašykite, kiek kliūties viršus yra aukščiau jūsų akių ir koks horizontalus atstumas iki jos.</p>
            <form id="sun-obstacle">
              <label>Aukščio skirtumas (m)<input type="number" min="0.01" step="any" inputmode="decimal" value="3" name="height" required></label>
              <label>Atstumas (m)<input type="number" min="0.01" step="any" inputmode="decimal" value="30" name="distance" required></label>
              <button type="submit">Pritaikyti kampą</button>
            </form>
            <p id="sun-measure-warning" role="status" hidden></p>
          </details>
          <div class="sun-window__output" aria-live="polite" aria-atomic="true">
            <p id="sun-window-message"#{' hidden' unless missing}>#{missing ? "Šią dieną didžiausias Saulės aukštis yra apie #{max}°. Pasirinkite mažesnį kampą." : ''}</p>
            <div class="sun-window__times"#{' hidden' if missing}>#{samples}</div>
          </div>
        </div>
      </section>
    HTML
  end

  def shadow_samples
    @shadow_samples ||= begin
      path = File.expand_path('../data/editorial/shadow-samples.psv', __dir__)
      rows = File.readlines(path, chomp: true).reject(&:empty?).map { |row| row.split('|') }
      raise 'Missing or duplicate shadow samples' unless rows.map(&:first).sort == cities.map { |city| city.fetch('id') }.sort

      rows.to_h do |id, height, date1, time1, date2, time2|
        raise 'Invalid height' unless height.match?(/\A\d{1,2}(?:\.\d)?\z/) && height.to_f.positive?
        options = [[date1, time1], [date2, time2]].map do |date, time|
          raise 'Invalid shadow time' unless time.match?(/\A(?:[01]\d|2[0-3]):[0-5]\d\z/)
          stamp = Date.iso8601(date).strftime('%Y-%m-%d')
          %(<button type="button" data-shadow-day="#{stamp}" data-shadow-at="#{time}" data-shadow-height="#{height}">#{stamp} · #{time}</button>)
        end
        [id, options.join]
      end.freeze
    end
  end

  def shadow_panel(city, date, local)
    actions = if local
                buttons = shadow_samples.fetch(city.fetch('id'))
                %(<div class="sun-shadow__samples" data-sun-interactive hidden role="group" aria-label="Išbandykite abu pavyzdžio laikus">#{buttons}</div>)
              end
    <<~HTML
      <section class="sun-panel sun-shadow" id="seselis" aria-labelledby="shadow-heading">
        <div class="sun-shadow__case">
          <h2 id="shadow-heading">Šešėlio ilgis ir kryptis</h2>
          {{ page.reading_example }}
      #{actions ? "    #{actions}" : ""}
        </div>
        <div class="sun-shadow__work">
          <div data-shadow-controls data-sun-interactive hidden>
            <h3 tabindex="-1" id="shadow-place">Šešėlis #{CGI.escapeHTML(city.fetch('locative'))}</h3>
            <div class="sun-shadow__fields">
              <label>Šešėlio data<input id="shadow-date" type="date" min="2000-01-01" max="2100-12-31" required value="#{date}"></label>
              <label>Vietos laikas<input id="shadow-time" type="time" required value="12:00"></label>
              <label>Aukštis (m)<input id="shadow-height" type="number" min="0.1" max="100" step="0.1" required value="2" inputmode="decimal"></label>
            </div>
            <div class="sun-shadow__output" role="status" aria-atomic="true">
              <span id="shadow-compass" aria-hidden="true" hidden>Š</span>
              <div><strong id="shadow-length"></strong><span id="shadow-bearing"></span></div>
            </div>
          </div>
          <p>Skaičiuojame vertikalaus daikto šešėlį ant lygaus paviršiaus. Aukštį dalijame iš Saulės aukščio kampo tangento. Šešėlis krypsta priešingai nei Saulė. Žemiau 3° rezultato nerodome, nes šviesą lengvai užstoja vietos kliūtys.</p>
          <a href="https://aa.usno.navy.mil/data/AltAz">Saulės aukštis ir azimutas pagal USNO</a>
        </div>
      </section>
    HTML
  end

  def body(place = nil)
    primary = PRIMARY_CITIES.map { |id| cities.find { |city| city['id'] == id } }
    other = cities.reject { |city| PRIMARY_CITIES.include?(city['id']) }
    city = place || primary.first
    selected_id = city.fetch('id')
    week = city_readings.fetch(selected_id)
    day = week.fetch('rows').first
    title = 'Saulėtekis ir saulėlydis'
    title += " #{CGI.escapeHTML(city.fetch('locative'))}" if place
    buttons = MOMENTS.map do |key, label, id|
      %(<button type="button" data-sun-moment="#{key}" aria-pressed="false"><span>#{label}</span><time id="#{id}">––</time></button>)
    end.join
    <<~HTML
      <div class="sun-atlas">
        <header class="sun-atlas__hero dark-surface">
          <div class="sun-atlas__intro">
            <p class="sun-eyebrow" data-dark-accent>Saulės ritmas virš Lietuvos</p>
            <h1 id="sun-page-title">#{title}</h1>
            <p>Pasirinkite miestą ir datą. Sužinokite Saulės laikus, dienos trukmę ir stebėkite, kaip Saulė juda nuo aušros iki vakaro.</p>
            <div class="sun-controls" aria-label="Miestas ir data">
              <label>Miestas<select id="sun-city" disabled><optgroup label="Didieji miestai">#{options(primary, selected_id)}</optgroup><optgroup label="Kiti Lietuvos miestai">#{options(other, selected_id)}</optgroup></select></label>
              <label>Data<input id="sun-date" type="date" min="2000-01-01" max="2100-12-31" value="#{day.fetch('date')}" required disabled></label>
              <button id="sun-today" type="button" disabled>#{icon('today', 19)} Šiandien</button>
            </div>
          </div>
          <img class="sun-atlas__art" src="/assets/visuals/solar-atlas.svg" width="420" height="215" alt="" aria-hidden="true" decoding="async">
        </header>
        <section id="sun-tool" class="sun-tool" aria-label="Saulės laikai ir simuliacija">
          <p id="sun-summary" class="visually-hidden" role="status" aria-live="polite"></p>
          <p id="sun-error" role="alert" hidden></p>
          <noscript><p class="sun-panel">Įjunkite „JavaScript“, jei norite pasirinkti kitą datą ar paleisti Saulės kelio simuliaciją. Kitų miestų laikus galite atverti puslapio apačioje.</p></noscript>
          #{answer(city, day)}
          <section class="sun-metrics" aria-label="Dienos Saulės laikai">
            #{metric('rise', 'Saulėtekis', 'sunrise-time', 'sunrise-date', day.fetch('sunrise'))}
            #{metric('noon', 'Saulės vidurdienis', 'sun-noon', 'sun-noon-alt', day.fetch('noon'), 'Aukščiausiai virš horizonto')}
            #{metric('set', 'Saulėlydis', 'sunset-time', 'sunset-date', day.fetch('sunset'))}
            #{metric('length', 'Dienos trukmė', 'sun-day-length', 'sun-day-change', day.fetch('daylight'))}
          </section>
          #{light_window(city, week, place)}
          #{shadow_panel(city, day.fetch("date"), place)}
          #{outlook(city, week.fetch('rows'), week.fetch('comparison'))}#{seasonal_comparison(city, week) if place}
          <section class="sun-stage sun-panel" data-sun-interactive hidden aria-labelledby="sun-experience-title">
            <header class="sun-stage__header">
              <div><h2 id="sun-experience-title" tabindex="-1">Saulės kelias danguje</h2><p id="sun-scene-caption">Pasirinktos vietos laikas ir apšvietimas.</p></div>
              <button id="sun-trajectory" type="button" aria-pressed="true"><span aria-hidden="true" class="sun-trajectory-line"></span> Saulės trajektorija</button>
            </header>
            <div class="sun-stage__visual">
              <div id="sun-scene" class="sun-scene" role="img" aria-label="Saulės kelias danguje">
                <img src="/assets/visuals/solar-atlas.svg" width="420" height="215" alt="" aria-hidden="true" decoding="async">
              </div>
              <div class="sun-stage__telemetry dark-surface">
                <div><strong id="sun-sim-time">––</strong><span id="sun-sim-phase" data-dark-accent>Vietos laikas</span></div>
                <div><span>Saulės aukštis</span><strong id="sun-altitude">––</strong></div>
                <div><span>Azimutas nuo šiaurės</span><strong id="sun-azimuth">––</strong></div>
              </div>
            </div>
            <div class="sun-scrubber">
              <div class="sun-scrubber__head">
                <label for="sun-scrubber">Simuliacijos laikas <output id="sun-sim-output" for="sun-scrubber">––</output></label>
                <button id="sun-play" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M8 5.5v13l10-6.5z"/></svg><span>Paleisti animaciją</span></button>
              </div>
              <input id="sun-scrubber" type="range" min="0" max="1000" step="1" value="0">
              <div class="sun-moments" role="group" aria-label="Pasirinkti Saulės įvykį">#{buttons}</div>
              <p class="sun-stage__note">Horizontas scheminis, o Saulės diskas padidintas, kad būtų lengviau matyti. Tai apskaičiuotas vaizdas esant giedram dangui.</p>
            </div>
          </section>
          <div class="sun-insights" data-sun-interactive hidden>
            <section class="sun-panel sun-analysis" aria-labelledby="sun-month-title">
              <h2 id="sun-month-title">Dienos šviesa per mėnesį</h2>
              <p id="sun-chart-caption"></p>
              <div id="sun-chart" class="sun-chart"></div>
              <details class="sun-data-details">
                <summary>Mėnesio Saulės laikų lentelė #{icon('chevron', 18)}</summary>
                <div class="table-scroll" tabindex="0" role="region" aria-label="Mėnesio Saulės laikai">
                  <table class="data-table"><caption id="sun-table-caption"></caption>
                    <thead><tr><th scope="col">Data</th><th scope="col">Saulėtekis</th><th scope="col">Vidurdienis</th><th scope="col">Saulėlydis</th><th scope="col">Dienos trukmė</th><th scope="col">Civilinė prieblanda</th></tr></thead>
                    <tbody id="sun-rows"></tbody>
                  </table>
                </div>
              </details>
            </section>
            <section class="sun-panel sun-analysis" aria-labelledby="sun-year-title">
              <h2 id="sun-year-title">Dienos šviesa per metus</h2>
              <p id="sun-year-chart-caption"></p>
              <div id="sun-year-chart" class="sun-chart"></div>
              <details class="sun-data-details">
                <summary>Metų trukmės suvestinė #{icon('chevron', 18)}</summary>
                <div class="table-scroll" tabindex="0" role="region" aria-label="Mėnesio dienos trukmė">
                  <table class="data-table"><caption id="sun-year-caption"></caption>
                    <thead><tr><th scope="col">Mėnuo</th><th scope="col">Vidurkis</th><th scope="col">Trumpiausia diena</th><th scope="col">Ilgiausia diena</th></tr></thead>
                    <tbody id="sun-year-rows"></tbody>
                  </table>
                </div>
              </details>
            </section>
          </div>
          #{method_section(place)}
        </section>
        #{city_directory(primary, other, place.nil?)}
        #{Phase568Pages.links([['astronominis-kalendorius/','Astronominis kalendorius','Lygiadieniai, saulėgrįžos ir dangaus reiškiniai.'],['menulio-fazes/','Mėnulio fazės','Jaunaties, pilnaties ir ketvirčių laikai.'],['metu-laikai/','Metų laikai','Astronominės ir meteorologinės metų laikų ribos.']])}
      </div>
    HTML
  end
end
