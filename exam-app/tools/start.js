'use strict';
/*
 * What the "Start Exam Room" files run: checks Node, finds a copy that is already running, starts the server and opens
 * the teacher page. Written in old JavaScript so that an old Node gets as far as the message about its version.
 *
 * Exit codes: 0 stopped normally, 1 could not start, 3 Node is too old.
 * EXAM_ROOM_NO_BROWSER=1 prints the address without opening it.
 */
var http = require('http');
var path = require('path');
var spawn = require('child_process').spawn;

var ROOT = path.join(__dirname, '..');
var NEEDED = 22;
var FIRST_PORT = 8080;
var PORTS = 10;
var LINE = '------------------------------------------------------------';

function say(lines) { console.log([].concat(lines).join('\n')); }

function oldNode(version) { return parseInt(String(version).replace(/^v/, ''), 10) < NEEDED; }

function openCommand(url, platform) {
  if (platform === 'win32') {
    return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/c', 'start "" "' + url + '"'], options: { windowsVerbatimArguments: true, windowsHide: true } };
  }
  if (platform === 'darwin') return { file: 'open', args: [url], options: {} };
  return { file: 'xdg-open', args: [url], options: {} };
}

function openPage(url) {
  if (process.env.EXAM_ROOM_NO_BROWSER) return;
  var c = openCommand(url, process.platform);
  c.options.stdio = 'ignore';
  c.options.detached = process.platform !== 'win32'; // Ctrl+C here must not close the browser
  var told = false;
  function failed() {
    if (told) return;
    told = true;
    say('The browser did not open by itself. Open the teacher page address above.');
  }
  var child = spawn(c.file, c.args, c.options);
  child.on('error', failed);
  child.on('exit', function (code) { if (code) failed(); });
  child.unref();
}

// Calls back with the port on which this very copy of Exam Room, with the same data folder, already answers, or null.
function findRunning(ports, instance, done) {
  var left = ports.length, over = false;
  function finish(port) {
    left -= 1;
    if (over || (port === null && left > 0)) return;
    over = true;
    done(port);
  }
  if (!left) { done(null); return; }
  ports.forEach(function (port) {
    var settled = false;
    function one(value) { if (!settled) { settled = true; finish(value); } }
    var req = http.get({ host: '127.0.0.1', port: port, path: '/api/check', agent: false }, function (res) {
      var text = '';
      res.on('data', function (d) { text += d; if (text.length > 5000) req.destroy(); });
      res.on('end', function () {
        var data = null;
        try { data = JSON.parse(text); } catch (e) { /* another program */ }
        one(data && data.app === 'exam-room' && data.id === instance ? port : null);
      });
      res.on('close', function () { one(null); });
    });
    req.setTimeout(1500, function () { req.destroy(); one(null); });
    req.on('error', function () { one(null); });
  });
}

function start() {
  var server = require('../server.js');
  var fixed = process.env.PORT !== undefined && process.env.PORT !== '';
  var ports = [];
  for (var i = 0; i < (fixed ? 1 : PORTS); i++) ports.push((fixed ? Number(process.env.PORT) : FIRST_PORT) + i);
  var dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));

  findRunning(ports.filter(function (p) { return p > 0 && p < 65536; }), server.instanceId(dataDir), function (port) {
    if (port) {
      var here = 'http://localhost' + (port === 80 ? '' : ':' + port) + '/teacher';
      say(['', 'Exam Room is already running on this computer.', 'Teacher page: ' + here, '']);
      openPage(here);
      return;
    }
    server.main({
      nextPorts: fixed ? 0 : PORTS - 1,
      onReady: function (app) {
        var first = app.needsPassword();
        var url = app.startUrl();
        var join = app.joinUrls()[0];
        var alone = /^http:\/\/localhost(:|$)/.test(join);
        say(['', LINE, '  Exam Room is running. Keep this window open.', '  Closing it stops Exam Room for everybody.', LINE, '',
          first ? '  Choose your teacher password on this page:' : '  Teacher page, on this computer:', '    ' + url, '',
          '  Address for students:', alone ? '    None yet, because this computer is not on a network.' : '    ' + join, '']);
        if (process.platform === 'win32') {
          say(['  If Windows asks about the firewall, tick the boxes it shows and',
            '  choose Allow access. Without that, students cannot connect.', '']);
        }
        if (process.platform === 'darwin') {
          say(['  If the Mac asks whether to accept incoming connections, choose Allow.', '']);
          // Keeps the Mac awake for as long as this program runs.
          spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', function () {}).unref();
        }
        openPage(url);
      }
    });
  });
}

module.exports = { oldNode: oldNode, openCommand: openCommand, findRunning: findRunning };

if (require.main === module) {
  if (oldNode(process.versions.node)) {
    say(['', 'This computer has Node.js ' + process.versions.node + ', which is too old for Exam Room.',
      'Install version ' + NEEDED + ' or later (the one marked LTS) from https://nodejs.org', 'and start Exam Room again.', '']);
    process.exitCode = 3;
  } else {
    start();
  }
}
