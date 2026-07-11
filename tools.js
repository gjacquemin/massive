const fs = require("fs");
const {execSync} = require("child_process");
const util = require("util")

module.exports = {
    log: function(log, addNewLine=false) {
        if(addNewLine)  console.log("\n");
        console.log(log);
    },
    fulllog: function (log) {
        console.log(util.inspect(log, {showHidden: false, depth: null, colors: true}))
    },
    isValidDate: function (d) {
        return d instanceof Date && !isNaN(d);
    },
    parseMillisecondsIntoReadableTime: function (milliseconds){
        //Get hours from milliseconds
        var hours = milliseconds / (1000*60*60);
        var absoluteHours = Math.floor(hours);
        var h = absoluteHours > 9 ? absoluteHours : '0' + absoluteHours;

        //Get remainder from hours and convert to minutes
        var minutes = (hours - absoluteHours) * 60;
        var absoluteMinutes = Math.floor(minutes);
        var m = absoluteMinutes > 9 ? absoluteMinutes : '0' +  absoluteMinutes;

        //Get remainder from minutes and convert to seconds
        var seconds = (minutes - absoluteMinutes) * 60;
        var absoluteSeconds = Math.floor(seconds);
        var s = absoluteSeconds > 9 ? absoluteSeconds : '0' + absoluteSeconds;

        var ms = milliseconds - (absoluteHours * 3600 + absoluteMinutes * 60 + absoluteSeconds) * 1000;
        if(ms == 0) ms = "";
        else        ms = "_" + ms;
        /*
        if(h == "00")
            return m + 'mn_' + s + "s" + ms;
        else
            return h + 'h_' + m + 'mn_' + s + "s" + ms;
        */

        if(h == "00")
            return m + ':' + s;
        else
            return h + ':' + m + ':' + s;
    },
    humanFileSize: function (bytes, si=true, dp=1) {
        const thresh = si ? 1000 : 1024;

        if (Math.abs(bytes) < thresh) {
            return bytes + ' B';
        }

        const units = si 
            ? ['kB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'] 
            : ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
        let u = -1;
        const r = 10**dp;

        do {
            bytes /= thresh;
            ++u;
        } while (Math.round(Math.abs(bytes) * r) / r >= thresh && u < units.length - 1);


        return bytes.toFixed(dp) + ' ' + units[u];
    },
    isNumber: function (n) {
        return !isNaN(parseFloat(n)) && !isNaN(n - 0)
    },
    isVideo: function(file) {
        if((this.hasVideoMetadata(file)) || (this.isVideoMP4(file)) || (file.extname == ".m4v") || (file.extname == ".mov"))
            return true;
        return false;
    },
    isVideoMP4: function(file) {
        if(file.extname == ".mp4")
            return true;
        return false;
    },
    hasVideoMetadata: function(file) {
        if(file.video)
            return true;
        return false;
    },
    trash: function(filePath) {
        if(fs.existsSync(filePath)) { 
            try {
                execSync(`trash "${filePath}"`);
            }
            catch(err) {
                return false;
            }
            return true;
        }
        return false;
    }
}